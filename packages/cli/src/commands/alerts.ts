import type { Command } from "commander";
import { readFile } from "node:fs/promises";
import { readLogFiles } from "../reader.js";
import { evaluateAlertRules, validateAlertRules } from "../analysis/alert-rules.js";

export function registerAlertsCommand(program: Command) {
  const alerts = program.command("alerts").description("Evaluate configurable log alert rules");
  alerts.command("check").argument("<files...>").requiredOption("--rules <path>", "JSON alert rules file")
    .option("--json", "print JSON").option("--fail-on-alert", "exit with status 1 when a rule triggers")
    .action(async (files: string[], options: { rules: string; json?: boolean; failOnAlert?: boolean }) => {
      try {
        const rules = validateAlertRules(JSON.parse(await readFile(options.rules, "utf8")));
        const rows = evaluateAlertRules((await readLogFiles(files)).entries, rules);
        if (options.json) console.log(JSON.stringify(rows, null, 2));
        else for (const row of rows) console.log(`${row.triggered ? "ALERT" : "ok"}\t${row.name}\t${row.metric}=${row.value ?? "n/a"}\tthreshold=${row.threshold}\tsamples=${row.samples}`);
        if (options.failOnAlert && rows.some(row => row.triggered)) process.exitCode = 1;
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
