import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { parseDurationMs } from "../filter.js";
import { detectServiceSpikes, streamDetectServiceSpikes } from "../analysis/service-anomalies.js";
import type { LogEntry } from "../types.js";
import { makeFilter, type LevelFilterOptions } from "../filter.js";
import { collectStringOption } from "./option-collectors.js";
import { displayReportTime } from "../time-display.js";

export function registerServiceSpikesCommand(program: Command) {
  program.command("service-spikes").description("Find anomalous error bursts independently for each service")
    .argument("<files...>").option("--bucket <duration>", "bucket width", "1m")
    .option("--sensitivity <z>", "robust z-score threshold", "3").option("--field <path>", "service metadata field")
    .option("--level <level>", "event level to watch", "ERROR").option("--json")
    .option("--stream", "count service buckets without loading entries").option("--max-buckets <n>", "maximum retained service/time buckets", "100000")
    .option("--where <query>").option("--grep <pattern>").option("--after <when>").option("--before <when>")
    .option("--exclude <glob>", "exclude matching input files; repeat or comma-separate", collectStringOption, [])
    .action(async (files: string[], options: LevelFilterOptions & { bucket: string; sensitivity: string; field?: string; level: string; json?: boolean; stream?: boolean; maxBuckets: string; exclude: string[] }) => {
      try {
        const bucket = parseDurationMs(options.bucket);
        const sensitivity = Number(options.sensitivity);
        if (!bucket) throw new Error("invalid --bucket duration");
        if (!Number.isFinite(sensitivity) || sensitivity <= 0) throw new Error("--sensitivity must be positive");
        const level = options.level.toUpperCase() as LogEntry["level"];
        if (!["ERROR", "WARN", "INFO", "DEBUG", "UNKNOWN"].includes(level)) throw new Error("invalid --level");
        const matches = makeFilter(options);
        const rows = options.stream
          ? await streamDetectServiceSpikes(files, bucket, sensitivity, options.field, level, Number(options.maxBuckets), matches, options.exclude)
          : detectServiceSpikes((await readLogFiles(files, { exclude: options.exclude })).entries.filter(matches), bucket, sensitivity, options.field, level);
        if (options.json) console.log(JSON.stringify(rows, null, 2));
        else if (!rows.length) console.log("no per-service anomalies detected");
        else for (const row of rows) for (const spike of row.spikes)
          console.log(`${row.service}\t${displayReportTime(spike.from.toISOString())}\t${spike.count} events\tz=${spike.score}\tconfidence=${spike.confidence}\tbaseline=${spike.baselineBuckets} buckets (median ${spike.baselineMedian}, MAD ${spike.baselineMad})`);
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
