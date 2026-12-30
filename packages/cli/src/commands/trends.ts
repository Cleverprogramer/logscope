import type { Command } from "commander";
import { trendPeriods } from "../analysis/investigation.js";
import { makeFilter, type LevelFilterOptions } from "../filter.js";
import { readLogFiles } from "../reader.js";
import { collectStringOption } from "./option-collectors.js";

export function registerTrendsCommand(program: Command) {
  program.command("trends").description("Compare daily or weekly log performance")
    .argument("<files...>").option("--period <period>", "day or week (UTC)", "day")
    .option("--level <levels>").option("--where <query>").option("--after <when>").option("--before <when>")
    .option("--exclude <glob>", "exclude matching files", collectStringOption, []).option("--json")
    .action(async (files: string[], options: LevelFilterOptions & { period: string; exclude: string[]; json?: boolean }) => {
      try {
        if (options.period !== "day" && options.period !== "week") throw new Error("--period must be day or week");
        const matches = makeFilter(options);
        const rows = trendPeriods((await readLogFiles(files, { exclude: options.exclude })).entries.filter(matches), options.period);
        if (options.json) console.log(JSON.stringify(rows, null, 2));
        else {
          console.log("period UTC\tlines\terrors\terror %\tp95 ms\tchange p95 ms");
          for (const row of rows) console.log([row.start.slice(0, 10), row.lines, row.errors,
            row.errorRate === null ? "n/a" : (row.errorRate * 100).toFixed(2), row.latency.p95 ?? "n/a", row.delta?.p95Ms ?? "n/a"].join("\t"));
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
