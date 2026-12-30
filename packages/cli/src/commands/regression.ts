import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { compareDimensionPerformance, comparePerformance, regressionExitCode, type RegressionDimension } from "../analysis/regression.js";
import { collectStringOption } from "./option-collectors.js";

export function registerRegressionCommand(program: Command) {
  program.command("regression").description("Compare release performance against a baseline")
    .argument("<before>").argument("<after>")
    .option("--p95-increase <percent>", "maximum relative p95 increase", "20")
    .option("--error-increase <points>", "maximum error rate increase in percentage points", "1")
    .option("--no-latency", "skip the latency check").option("--no-errors", "skip the error rate check")
    .option("--min-samples <n>", "minimum samples in each input", "1").option("--json")
    .option("--by <dimension>", "compare each service or normalized route independently")
    .option("--exclude <glob>", "exclude matching input files; repeat or comma-separate", collectStringOption, [])
    .action(async (before: string, after: string, options: {
      p95Increase: string; errorIncrease: string; latency: boolean; errors: boolean; minSamples: string; json?: boolean; by?: string; exclude: string[];
    }) => {
      try {
        if (before === "-" && after === "-") throw new Error("stdin may only be read once");
        if (options.by !== undefined && options.by !== "service" && options.by !== "route") throw new Error("--by must be service or route");
        const a = await readLogFiles([before], { exclude: options.exclude }), b = await readLogFiles([after], { exclude: options.exclude });
        const numeric = (v: string) => v.trim() ? Number(v) : NaN;
        const limits = {
          p95Increase: options.latency ? numeric(options.p95Increase) : undefined,
          errorIncrease: options.errors ? numeric(options.errorIncrease) : undefined,
          minSamples: numeric(options.minSamples),
        };
        if (options.by) {
          const results = compareDimensionPerformance(a.entries, b.entries, options.by as RegressionDimension, limits);
          if (options.json) console.log(JSON.stringify(results, null, 2));
          else for (const result of results) for (const c of result.checks)
            console.log(`${result.name}\t${c.status}\t${c.metric}\t${c.before ?? "n/a"} → ${c.after ?? "n/a"} · increase ${c.increase ?? "n/a"}${c.metric === "p95" ? "%" : " points"} · limit ${c.limit}`);
          process.exitCode = regressionExitCode(results.flatMap(result => result.checks));
        } else {
          const result = comparePerformance(a.entries, b.entries, limits);
          if (options.json) console.log(JSON.stringify(result, null, 2));
          else for (const c of result.checks) console.log(c.status + " " + c.metric + " " +
            (c.before ?? "n/a") + " → " + (c.after ?? "n/a") + " · increase " + (c.increase ?? "n/a") +
            (c.metric === "p95" ? "%" : " points") + " · limit " + c.limit);
          process.exitCode = regressionExitCode(result.checks);
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 2; }
    });
}
