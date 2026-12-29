import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { parseDurationMs } from "../filter.js";
import { compareBaseline } from "../analysis/baseline.js";

export function registerBaselineCommand(program: Command) {
  program.command("baseline").description("Compare the latest log window with the preceding equal window")
    .argument("<files...>").option("--window <duration>", "window size, such as 30m", "1h")
    .option("--json", "print JSON").action(async (files: string[], options: { window: string; json?: boolean }) => {
      try {
        const ms = parseDurationMs(options.window);
        if (!ms) throw new Error("invalid --window duration");
        const result = compareBaseline((await readLogFiles(files)).entries, ms);
        if (!result) throw new Error("no timestamped entries");
        if (options.json) console.log(JSON.stringify(result, null, 2));
        else {
          console.log(`baseline comparison · boundary ${result.boundary} · end ${result.end}`);
          for (const [label, w] of [["baseline", result.baseline], ["current", result.current]] as const)
            console.log(`${label}: ${w.lines} lines · ${w.errors} errors · rate ${w.errorRate === null ? "n/a" : (w.errorRate * 100).toFixed(1) + "%"} · p95 ${w.latency.p95 ?? "n/a"} ms`);
          for (const g of result.groups.added.slice(0, 10)) console.log(`+ ${g.level} ×${g.count} ${g.sample}`);
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
