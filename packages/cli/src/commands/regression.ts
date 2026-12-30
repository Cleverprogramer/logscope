import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { comparePerformance, regressionExitCode } from "../analysis/regression.js";

export function registerRegressionCommand(program: Command) {
  program.command("regression").description("Compare release performance against a baseline")
    .argument("<before>").argument("<after>")
    .option("--p95-increase <percent>", "maximum relative p95 increase", "20")
    .option("--error-increase <points>", "maximum error rate increase in percentage points", "1")
    .option("--no-latency", "skip the latency check").option("--no-errors", "skip the error rate check")
    .option("--min-samples <n>", "minimum samples in each input", "1").option("--json")
    .action(async (before: string, after: string, options: {
      p95Increase: string; errorIncrease: string; latency: boolean; errors: boolean; minSamples: string; json?: boolean;
    }) => {
      try {
        if (before === "-" && after === "-") throw new Error("stdin may only be read once");
        const a = await readLogFiles([before]), b = await readLogFiles([after]);
        const numeric = (v: string) => v.trim() ? Number(v) : NaN;
        const result = comparePerformance(a.entries, b.entries, {
          p95Increase: options.latency ? numeric(options.p95Increase) : undefined,
          errorIncrease: options.errors ? numeric(options.errorIncrease) : undefined,
          minSamples: numeric(options.minSamples),
        });
        if (options.json) console.log(JSON.stringify(result, null, 2));
        else for (const c of result.checks) console.log(c.status + " " + c.metric + " " +
          (c.before ?? "n/a") + " → " + (c.after ?? "n/a") + " · increase " + (c.increase ?? "n/a") +
          (c.metric === "p95" ? "%" : " points") + " · limit " + c.limit);
        process.exitCode = regressionExitCode(result.checks);
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 2; }
    });
}
