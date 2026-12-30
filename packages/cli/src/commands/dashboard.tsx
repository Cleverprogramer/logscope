import type { Command } from "commander";
import chalk from "chalk";
import { readFile } from "node:fs/promises";
import React from "react";
import { render } from "ink";
import { readAnnotations } from "../annotations.js";
import { ReplayDashboard } from "../dashboard/replay.js";
import { Dashboard } from "../dashboard/Dashboard.js";
import { expandPaths, excludePaths } from "../reader.js";
import { parseLog } from "../parser/index.js";
import { followLines } from "../tailer.js";
import { parseSince } from "../filter.js";
import { parseArrivedLine } from "./tail.js";
import { getTheme, type DashboardTheme } from "../dashboard/themes.js";
import { getConfig } from "../config.js";
import { setAsciiMode } from "../symbols.js";
import { resolvePanels } from "../dashboard/layout.js";
import { LiveAlertRuleEvaluator, validateAlertRules, type AlertResult } from "../analysis/alert-rules.js";
import { retainRecent } from "../dashboard/retention.js";
import { collectStringOption } from "./option-collectors.js";

export interface DashboardOptions {
  level?: string;
  since?: string;
  grep?: string;
  theme?: string;
  ascii?: boolean;
  icons?: boolean;
  banner?: boolean;
  replay?: boolean;
  speed?: string;
  panels?: string;
  annotations?: string;
  rules?: string;
  maxEntries?: string;
  exclude?: string[];
}

const LEVEL_ALIASES = ["error", "warn", "warning", "info", "debug", "unknown"];

/**
 * `logscope dashboard <file>` — live-updating full-screen terminal UI.
 * Loads the file, applies filters, then follows appends and re-renders as
 * new lines land.
 */
export async function dashboardCommand(input: string | string[], options: DashboardOptions): Promise<void> {
  const expanded = [...new Set((await Promise.all((Array.isArray(input) ? input : [input]).map(expandPaths))).flat())];
  const paths = excludePaths(expanded, options.exclude);
  if (paths.length === 0) throw new Error("all input files were excluded");
  const maxEntries = Number(options.maxEntries ?? "10000");
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) throw new Error("--max-entries must be a positive integer");
  const contents = await Promise.all(paths.map(async path => {
    try { return Buffer.from(await Bun.file(path).arrayBuffer()); }
    catch { throw new Error(`file not found: ${path}`); }
  }));
  const file = paths.join(", ");
  const activeFilters: string[] = [];
  activeFilters.push(`retention=${maxEntries}`);
  if (options.rules && options.replay) throw new Error("--rules is only supported in live dashboard mode");
  const config = getConfig();
  setAsciiMode(options.ascii);
  const theme: DashboardTheme = getTheme(options.theme ?? config.theme, config.colors);
  const panels = resolvePanels(options.panels !== undefined ? options.panels.split(",").map(p => p.trim()).filter(Boolean) : config.dashboard?.panels);
  if (options.rules && !panels.includes("alerts")) panels.push("alerts");
  activeFilters.push(`theme=${theme.name}`);
  const levelsWanted = options.level
    ? new Set(
        options.level
          .split(",")
          .map((l) => l.trim().toLowerCase())
          .filter((l) => LEVEL_ALIASES.includes(l)),
      )
    : null;
  if (levelsWanted) activeFilters.push(`level=${options.level}`);
  if (options.grep) {
    activeFilters.push(`grep=${options.grep}`);
    if (!grepRegexSafe(options.grep)) {
      throw new Error(`Invalid --grep pattern: ${options.grep}`);
    }
  }
  if (options.since) activeFilters.push(`since=${options.since}`);
  if (options.rules) activeFilters.push(`rules=${options.rules}`);

  const grepRegex = options.grep ? new RegExp(options.grep, "i") : null;
  const sinceCutoff = options.since ? parseSince(options.since) : null;

  const matches = (entry: { level: string; message: string; raw: string; timestamp: Date | null }) => {
    if (levelsWanted && !levelsWanted.has(entry.level.toLowerCase())) return false;
    if (grepRegex && !(grepRegex.test(entry.message) || grepRegex.test(entry.raw))) return false;
    if (sinceCutoff && (!entry.timestamp || entry.timestamp < sinceCutoff)) return false;
    return true;
  };

  // Retain a partial final line for the follower to complete after the snapshot.
  const offsets = contents.map(bytes => options.replay ? bytes.length : bytes.lastIndexOf(10) + 1);
  const allEntries = contents.flatMap((bytes, i) => parseLog(bytes.subarray(0, offsets[i]).toString("utf8")).entries
    .map(entry => ({ ...entry, source: paths[i]! })));
  const matchingEntries = allEntries.filter(matches);
  if (paths.length > 1) matchingEntries.sort((a, b) => (a.timestamp?.getTime() ?? Infinity) - (b.timestamp?.getTime() ?? Infinity) || 0);
  let entries = retainRecent(matchingEntries, maxEntries);

  let alertEvaluator: LiveAlertRuleEvaluator | null = null;
  let alertResults: AlertResult[] = [];
  if (options.rules) {
    const rules = validateAlertRules(JSON.parse(await readFile(options.rules, "utf8")));
    alertEvaluator = new LiveAlertRuleEvaluator(rules);
    for (const entry of allEntries) alertResults = alertEvaluator.push(entry);
  }

  if (options.annotations && !options.replay) throw new Error("--annotations requires --replay");
  if (options.replay) {
    const speed = Number(options.speed ?? "1");
    if (!Number.isFinite(speed) || speed <= 0 || speed > 64) throw new Error("--speed must be between 0 and 64");
    const annotations = options.annotations ? await readAnnotations(options.annotations) : [];
    const instance = render(<ReplayDashboard annotations={annotations} file={file} entries={entries} activeFilters={activeFilters} theme={theme} icons={options.icons} panels={panels} banner={options.banner} speed={speed} />, { exitOnCtrlC: true });
    await instance.waitUntilExit();
    return;
  }

  const instance = render(
    <Dashboard file={file} entries={entries} activeFilters={activeFilters} theme={theme} icons={options.icons} panels={panels} banner={options.banner} alertResults={alertResults} />,
    { exitOnCtrlC: true },
  );

  const controller = new AbortController();
  const follow = Promise.all(paths.map(async (path, i) => {
    const offset = offsets[i]!;
    const startLine = contents[i]!.subarray(0, offset).reduce((count, byte) => count + (byte === 10 ? 1 : 0), 0);
    try {
      for await (const { line, text } of followLines(path, {
        pollMs: 250, startLine, startOffset: offset, signal: controller.signal,
      })) {
        if (text === "__TRUNCATED__") continue;
        const entry = { ...parseArrivedLine(text, line), source: path };
        if (alertEvaluator) alertResults = alertEvaluator.push(entry);
        if (matches(entry)) entries = retainRecent([...entries, entry], maxEntries);
        instance.rerender(
          <Dashboard file={file} entries={entries} activeFilters={activeFilters} theme={theme} icons={options.icons} panels={panels} banner={options.banner} alertResults={alertResults} />
        );
      }
    } catch (error) {
      console.error(`could not follow ${path}: ${error instanceof Error ? error.message : error}`);
    }
  }));

  await instance.waitUntilExit();
  controller.abort();
  await follow;
}

function grepRegexSafe(pattern: string): boolean {
  try {
    new RegExp(pattern, "i");
    return true;
  } catch {
    return false;
  }
}

/** Register the dashboard subcommand on the CLI program. */
export function registerDashboardCommand(program: Command): void {
  program
    .command("dashboard")
    .description("Open the live-updating terminal dashboard for a log file")
    .argument("<files...>", "log files or glob patterns")
    .option("--level <levels>", 'filter by level(s), e.g. "error,warn"')
    .option("--since <when>", 'only include entries after this time ("30s", "2h", ISO date)')
    .option("--grep <pattern>", "filter by text/regex match")
    .option("--theme <name>", "color theme: default, dracula, solarized, monokai, nord")
    .option("--panels <names>", "comma-separated dashboard panels: stats,rate,services,alerts,groups,entries")
    .option("--ascii", "use ASCII-only symbols")
    .option("--icons", "prefix levels with semantic icons")
    .option("--annotations <file>", "show annotations during replay")
    .option("--rules <file>", "show live rolling status for JSON alert rules")
    .option("--max-entries <n>", "maximum recent entries retained by the dashboard", "10000")
    .option("--exclude <glob>", "exclude matching input files; repeat or comma-separate", collectStringOption, [])
    .option("--replay", "replay historical entries in the dashboard")
    .option("--speed <n>", "replay speed multiplier", "1")
    .option("--banner", "show a static startup branding banner")
    .action(async (file: string[], options: DashboardOptions) => {
      try {
        await dashboardCommand(file, options);
      } catch (error) {
        console.error(chalk.red(`error:`), error instanceof Error ? error.message : error);
        process.exitCode = 1;
      }
    });
}
