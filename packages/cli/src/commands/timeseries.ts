import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { makeFilter, parseDurationMs, type LevelFilterOptions } from "../filter.js";
import { streamTimeBuckets, timeBuckets, type TimeSeriesDimension } from "../analysis/timeseries.js";
import { collectStringOption } from "./option-collectors.js";

export function registerTimeseriesCommand(program: Command) {
  program.command("timeseries").description("Aggregate log volume, levels and latency into time buckets")
    .argument("<files...>").option("--interval <duration>", "bucket width", "1m")
    .option("--by <dimension>", "split each bucket by service, route or status")
    .option("--field <path>", "metadata field used for --by")
    .option("--stream", "aggregate with bounded memory").option("--max-buckets <n>", "maximum retained time buckets", "100000")
    .option("--level <levels>").option("--where <query>").option("--grep <pattern>").option("--after <when>").option("--before <when>")
    .option("--exclude <glob>", "exclude matching input files; repeat or comma-separate", collectStringOption, [])
    .option("--json", "print JSON").action(async (files: string[], options: LevelFilterOptions & { interval: string; by?: string; field?: string; stream?: boolean; maxBuckets: string; json?: boolean; exclude: string[] }) => {
      try {
        if (options.by !== undefined && !["service", "route", "status"].includes(options.by))
          throw new Error("--by must be service, route or status");
        const intervalMs = parseDurationMs(options.interval);
        if (!intervalMs) throw new Error("invalid --interval duration");
        const matches = makeFilter(options);
        const dimensions = { by: options.by as TimeSeriesDimension | undefined, field: options.field };
        const rows = options.stream ? await streamTimeBuckets(files, intervalMs, Number(options.maxBuckets), matches, dimensions, options.exclude)
          : timeBuckets((await readLogFiles(files, { exclude: options.exclude })).entries.filter(matches), intervalMs, Number(options.maxBuckets), dimensions);
        if (options.json) console.log(JSON.stringify(rows, null, 2));
        else {
          console.log(["bucket", options.by ? options.by : undefined, "lines", "errors", "error %", "p95 ms", "durations"].filter(Boolean).join("\t"));
          for (const row of rows) console.log([row.start, row.dimension, row.lines, row.errors,
            row.errorRate === null ? "n/a" : (row.errorRate * 100).toFixed(2), row.latency.p95 ?? "n/a", row.latency.count].join("\t"));
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
