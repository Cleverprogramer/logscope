import type { Command } from "commander";
import { readFile } from "node:fs/promises";
import { readLogFiles } from "../reader.js";
import { evaluateAlertRules, streamEvaluateAlertRules, unsilencedAlerts, validateAlertRules } from "../analysis/alert-rules.js";
import { makeFilter, type LevelFilterOptions } from "../filter.js";
import { sendAlertWebhook } from "../analysis/webhook.js";
import { collectStringOption } from "./option-collectors.js";

export function registerAlertsCommand(program: Command) {
  const alerts = program.command("alerts").description("Evaluate configurable log alert rules");
  alerts.command("check").argument("<files...>").requiredOption("--rules <path>", "JSON alert rules file")
    .option("--json", "print JSON").option("--fail-on-alert", "exit with status 1 when a rule triggers")
    .option("--stream", "evaluate rules with bounded memory")
    .option("--webhook <url>", "POST triggered rules as JSON to an HTTP(S) endpoint")
    .option("--silence <rule>", "suppress webhook delivery for a rule name; repeat or use * for all", collect, [])
    .option("--exclude <glob>", "exclude matching input files; repeat or comma-separate", collectStringOption, [])
    .option("--level <levels>").option("--where <query>").option("--grep <pattern>").option("--after <when>").option("--before <when>")
    .action(async (files: string[], options: LevelFilterOptions & { rules: string; json?: boolean; failOnAlert?: boolean; stream?: boolean; webhook?: string; silence: string[]; exclude: string[] }) => {
      try {
        const rules = validateAlertRules(JSON.parse(await readFile(options.rules, "utf8")));
        const unknown = options.silence.filter(name => name !== "*" && !rules.some(rule => rule.name === name));
        if (unknown.length) throw new Error(`unknown alert rule in --silence: ${unknown.join(", ")}`);
        const matches = makeFilter(options);
        const rows = options.stream ? await streamEvaluateAlertRules(files, rules, matches, options.exclude)
          : evaluateAlertRules((await readLogFiles(files, { exclude: options.exclude })).entries.filter(matches), rules);
        if (options.webhook) await sendAlertWebhook(options.webhook, unsilencedAlerts(rows, options.silence));
        if (options.json) console.log(JSON.stringify(rows, null, 2));
        else for (const row of rows) console.log(`${row.triggered ? "ALERT" : "ok"}\t${row.name}\t${row.metric}=${row.value ?? "n/a"}\tthreshold=${row.threshold}\tsamples=${row.samples}`);
        if (options.failOnAlert && rows.some(row => row.triggered)) process.exitCode = 1;
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}

function collect(value: string, previous: string[]): string[] { previous.push(value); return previous; }
