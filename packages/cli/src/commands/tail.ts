import type { Command } from "commander";
import chalk from "chalk";
import { readFile } from "node:fs/promises";
import { parseLog, isContinuation } from "../parser/index.js";
import { parsePlainLine, unknownEntry } from "../parser/plain.js";
import { parseJsonLine } from "../parser/json.js";
import { followLines } from "../tailer.js";
import type { LogEntry } from "../types.js";
import { assertTimeZone, formatEntry, formatEntryJson } from "../format.js";
import { painter } from "../color.js";
import { ringBell, sendNotification } from "../notify.js";
import { setAsciiMode, symbol } from "../symbols.js";
import { AlertNotificationGate, LiveAlertRuleEvaluator, validateAlertRules, type AlertResult } from "../analysis/alert-rules.js";
import { sendAlertWebhook } from "../analysis/webhook.js";
import { parseDurationMs } from "../filter.js";
import { CsvLogParser, isCsvPath, parseCsvPrefix } from "../parser/csv.js";

export interface TailOptions {
  /** Start by showing the last N existing lines (tail -n behavior). */
  n?: string;
  /** Poll interval in milliseconds. */
  pollMs?: string;
  /** Alert when ≥ N ERROR entries arrive within any rolling 60s window. */
  alertRate?: string;
  /** JSON alert-rule file to evaluate against the live rolling window. */
  rules?: string;
  /** POST each triggered rule set as JSON to an HTTP(S) webhook. */
  webhook?: string;
  silence?: string[];
  dedupeWindow?: string;
  /** IANA timezone for displayed timestamps. */
  tz?: string;
  /** Output format: "text" (default) or "jsonl". */
  out?: string;
  /** OS-notify + bell when the alert threshold trips. */
  notify?: boolean;
  compact?: boolean;
  verbose?: boolean;
  ascii?: boolean;
  icons?: boolean;
  timeFormat?: string;
}

const DEFAULT_BACKREAD_LINES = 10;
const ALERT_WINDOW_MS = 60_000;
const ALERT_COOLDOWN_MS = 60_000;

/** Parse one freshly-arrived line, trying both formats before giving up. */
export function parseArrivedLine(raw: string, line: number): LogEntry {
  const parsed = parseLog(raw, { startLine: line }).entries[0] ?? parsePlainLine(raw) ?? parseJsonLine(raw);
  if (parsed) return { ...parsed, line };
  return unknownEntry(raw, line);
}

/**
 * `logscope tail <file>` — follow a file like `tail -f`, parsing and
 * color-coding each line as it lands. Detects truncation/rotation and keeps
 * counters; optional ERROR-rate spike alerts.
 */
export async function tailCommand(file: string, options: TailOptions): Promise<void> {
  if (options.compact && options.verbose) throw new Error("Options --compact and --verbose cannot be used together.");
  if ((options.webhook || options.silence?.length) && !options.rules) throw new Error("--webhook and --silence require --rules");
  setAsciiMode(options.ascii);
  // Fail fast with the friendly reader error if the file doesn't exist yet.
  const { result: initial, offset, lineCount, csvParser: initialCsvParser } = await readInitial(file);
  let csvParser = initialCsvParser;
  const backLines = clampInt(options.n, DEFAULT_BACKREAD_LINES, 0, 10_000);
  const pollMs = clampInt(options.pollMs, 250, 50, 5_000);
  const alertThreshold = options.alertRate
    ? clampInt(options.alertRate, Number.MAX_SAFE_INTEGER, 1, Number.MAX_SAFE_INTEGER)
    : null;
  const tz = options.tz ? assertTimeZone(options.tz) : undefined;
  const jsonl = options.out === "jsonl";
  let lastEntry: LogEntry | null = initial.entries.length > 0 ? initial.entries[initial.entries.length - 1]! : null;
  let ruleEvaluator: LiveAlertRuleEvaluator | null = null;
  let notificationGate: AlertNotificationGate | null = null;
  if (options.rules) {
    const rules = validateAlertRules(JSON.parse(await readFile(options.rules, "utf8")));
    const unknown = (options.silence ?? []).filter(name => name !== "*" && !rules.some(rule => rule.name === name));
    if (unknown.length) throw new Error(`unknown alert rule in --silence: ${unknown.join(", ")}`);
    ruleEvaluator = new LiveAlertRuleEvaluator(rules);
    const cooldownMs = parseDurationMs(options.dedupeWindow ?? "1m");
    if (cooldownMs === null) throw new Error("invalid --dedupe-window duration");
    notificationGate = new AlertNotificationGate(rules, cooldownMs, options.silence);
    for (const entry of initial.entries) ruleEvaluator.push(entry);
  }

  console.log(chalk.dim(`── tailing ${file} (ctrl+c to stop) ──`));
  if (ruleEvaluator) printTriggeredRules(ruleEvaluator.results(), file, options.notify, options.webhook, notificationGate);

  for (const entry of backLines ? initial.entries.slice(-backLines) : []) {
    console.log(jsonl ? formatEntryJson(entry) : formatEntry(entry, tz, { icons: options.icons, timeFormat: options.timeFormat, mode: options.compact ? "compact" : options.verbose ? "verbose" : undefined }));
  }

  let errorCount = 0;
  let warnCount = 0;
  let seenCount = 0;
  const recentErrorTimes: number[] = [];
  let lastAlertAt = 0;

  process.on("SIGINT", () => {
    console.log(
      chalk.dim(
        `\n── stopped · ${seenCount} new lines · ${errorCount} errors · ${warnCount} warnings ──`,
      ),
    );
    process.exit(0);
  });

  for await (const { line, text } of followLines(file, {
    pollMs,
    startLine: lineCount,
    startOffset: offset,
  })) {
    if (text === "__TRUNCATED__") {
      lastEntry = null;
      if (csvParser) csvParser = new CsvLogParser();
      console.log(chalk.yellow(`${symbol("⟳", "~")} file truncated/rotated, re-reading from start`));
      continue;
    }

    // Stack frames fold into the previous entry instead of standing alone.
    if (!csvParser && isContinuation(text) && lastEntry && !lastEntry.unparsed) {
      lastEntry.message += `\n${text}`;
      console.log(painter().dim(`      ${symbol("⤷", "->")} ${text.trim()}`));
      seenCount += 1;
    } else {
      const entry = csvParser ? csvParser.push(text, line) : parseArrivedLine(text, line);
      if (!entry) continue;
      console.log(jsonl ? formatEntryJson(entry) : formatEntry(entry, tz, { icons: options.icons, timeFormat: options.timeFormat, mode: options.compact ? "compact" : options.verbose ? "verbose" : undefined }));
      seenCount += 1;
      if (!entry.unparsed) lastEntry = entry;
      if (ruleEvaluator) printTriggeredRules(ruleEvaluator.push(entry), file, options.notify, options.webhook, notificationGate);
      if (entry.level === "ERROR") {
        errorCount += 1;
        recentErrorTimes.push(Date.now());
      } else if (entry.level === "WARN") {
        warnCount += 1;
      }
    }

    // Rolling ERROR-rate spike detection.
    if (alertThreshold !== null && recentErrorTimes.length > 0) {
      const now = Date.now();
      while (recentErrorTimes.length > 0 && now - recentErrorTimes[0]! > ALERT_WINDOW_MS) {
        recentErrorTimes.shift();
      }
      if (recentErrorTimes.length >= alertThreshold && now - lastAlertAt >= ALERT_COOLDOWN_MS) {
        lastAlertAt = now;
        ringBell();
        console.log(
          chalk.bgRed.white.bold(
            ` ⚠ ALERT: ${recentErrorTimes.length} errors in the last 60s (threshold ${alertThreshold}) `,
          ),
        );
        if (options.notify) {
          sendNotification(
            "logscope: ERROR spike",
            `${recentErrorTimes.length} errors in the last 60s while tailing ${file}`,
          );
        }
      }
    }
  }
}

function printTriggeredRules(results: AlertResult[], file: string, notify = false, webhook?: string,
  gate: AlertNotificationGate | null = null): void {
  const triggered = gate ? gate.filter(results) : results.filter(result => result.triggered);
  for (const result of triggered) {
    const detail = `${result.metric}=${result.value} threshold=${result.threshold} samples=${result.samples}`;
    ringBell();
    console.log(chalk.bgRed.white.bold(` ⚠ ALERT: ${result.name} · ${detail} `));
    if (notify) sendNotification(`logscope: ${result.name}`, `${detail} while tailing ${file}`);
  }
  if (webhook && triggered.length) void sendAlertWebhook(webhook, triggered)
    .catch(error => console.error(`alert webhook failed: ${error instanceof Error ? error.message : error}`));
}

async function readInitial(path: string) {
  let bytes: Buffer;
  try {
    bytes = Buffer.from(await Bun.file(path).arrayBuffer());
  } catch {
    throw new Error(`file not found: ${path}`);
  }
  const offset = bytes.lastIndexOf(10) + 1;
  const complete = bytes.subarray(0, offset);
  const text = complete.toString("utf8");
  const csv = isCsvPath(path) ? parseCsvPrefix(text) : null;
  return {
    result: csv?.result ?? parseLog(text),
    csvParser: csv?.parser ?? null,
    offset,
    lineCount: complete.reduce((count, byte) => count + (byte === 10 ? 1 : 0), 0),
  };
}

function clampInt(value: string | undefined, fallback: number, min: number, max: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function collect(value: string, previous: string[]): string[] { previous.push(value); return previous; }

/** Register the tail subcommand on the CLI program. */
export function registerTailCommand(program: Command): void {
  program
    .command("tail")
    .description("Follow a log file live, parsing and color-coding as lines arrive")
    .argument("<file>", "path to the log file")
    .option("-n <lines>", "show the last N existing lines before following", "10")
    .option("--poll-ms <ms>", "poll interval in milliseconds", "250")
    .option(
      "--alert-rate <count>",
      "alert when this many ERRORs arrive within a rolling 60s window",
    )
    .option("--rules <path>", "evaluate a JSON alert-rules file while following")
    .option("--webhook <url>", "POST triggered --rules results to an HTTP(S) endpoint")
    .option("--silence <rule>", "suppress notifications for a rule name; repeat or use * for all", collect, [])
    .option("--dedupe-window <duration>", "minimum time between notifications per rule", "1m")
    .option("--tz <zone>", "display timestamps in an IANA timezone, e.g. America/New_York")
    .option("--out <format>", 'output format: "text" (default) or "jsonl"')
    .option("--notify", "send OS notifications when alerts fire")
    .option("--compact", "minimal one-line human output")
    .option("--verbose", "include full metadata and multiline details")
    .option("--ascii", "use ASCII-only symbols")
    .option("--icons", "prefix levels with semantic icons")
    .option("--time-format <pattern>", "timestamp tokens: YYYY MM DD HH mm ss SSS")
    .action(async (file: string, options: TailOptions) => {
      try {
        await tailCommand(file, options);
      } catch (error) {
        console.error(chalk.red(`error:`), error instanceof Error ? error.message : error);
        process.exitCode = 1;
      }
    });
}
