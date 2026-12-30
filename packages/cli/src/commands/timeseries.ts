import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { makeFilter, parseDurationMs, type LevelFilterOptions } from "../filter.js";
import { streamTimeBuckets, timeBuckets } from "../analysis/timeseries.js";

export function registerTimeseriesCommand(program: Command) {
  program.command("timeseries").description("Aggregate log volume, levels and latency into time buckets")
    .argument("<files...>").option("--interval <duration>", "bucket width", "1m")
    .option("--stream", "aggregate with bounded memory").option("--max-buckets <n>", "maximum retained time buckets", "100000")
    .option("--level <levels>").option("--where <query>").option("--grep <pattern>").option("--after <when>").option("--before <when>")
    .option("--json", "print JSON").action(async (files: string[], options: LevelFilterOptions & { interval: string; stream?: boolean; maxBuckets: string; json?: boolean }) => {
      try {
        const intervalMs = parseDurationMs(options.interval);
        if (!intervalMs) throw new Error("invalid --interval duration");
        const matches = makeFilter(options);
        const rows = options.stream ? await streamTimeBuckets(files, intervalMs, Number(options.maxBuckets), matches)
          : timeBuckets((await readLogFiles(files)).entries.filter(matches), intervalMs, Number(options.maxBuckets));
        if (options.json) console.log(JSON.stringify(rows, null, 2));
        else {
          console.log("bucket\tlines\terrors\terror %\tp95 ms\tdurations");
          for (const row of rows) console.log([row.start, row.lines, row.errors,
            row.errorRate === null ? "n/a" : (row.errorRate * 100).toFixed(2), row.latency.p95 ?? "n/a", row.latency.count].join("\t"));
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
