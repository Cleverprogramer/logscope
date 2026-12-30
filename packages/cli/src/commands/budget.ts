import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { makeFilter, type LevelFilterOptions } from "../filter.js";
import { checkBudgets, performanceSummary } from "../analysis/performance.js";

export function registerBudgetCommand(program: Command) {
  program.command("budget").description("Check latency and error rate budgets")
    .argument("<files...>").option("--p95-ms <n>", "maximum p95 latency in milliseconds")
    .option("--error-percent <n>", "maximum error percentage")
    .option("--min-samples <n>", "minimum samples per metric", "1")
    .option("--level <levels>").option("--where <query>", "structured filter expression")
    .option("--grep <pattern>").option("--after <when>").option("--before <when>")
    .option("--json").action(async (files: string[], options: LevelFilterOptions & {
      p95Ms?: string; errorPercent?: string; minSamples: string; json?: boolean;
    }) => {
      try {
        const numeric = (v: string | undefined) => v === undefined ? undefined : v.trim() === "" ? NaN : Number(v);
        const limits = { p95Ms: numeric(options.p95Ms), errorPercent: numeric(options.errorPercent), minSamples: numeric(options.minSamples) };
        const summary = performanceSummary((await readLogFiles(files)).entries.filter(makeFilter(options)));
        const checks = checkBudgets(summary, limits);
        if (options.json) console.log(JSON.stringify({ summary, checks }, null, 2));
        else for (const check of checks) console.log(check.status + " " + check.metric + " " + (check.actual ?? "n/a") + " / " + check.limit);
        process.exitCode = checks.some(c => c.status === "fail") ? 1 : checks.some(c => c.status === "insufficient") ? 2 : 0;
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 2; }
    });
}
