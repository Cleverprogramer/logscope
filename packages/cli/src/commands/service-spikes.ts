import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { parseDurationMs } from "../filter.js";
import { detectServiceSpikes } from "../analysis/service-anomalies.js";
import type { LogEntry } from "../types.js";

export function registerServiceSpikesCommand(program: Command) {
  program.command("service-spikes").description("Find anomalous error bursts independently for each service")
    .argument("<files...>").option("--bucket <duration>", "bucket width", "1m")
    .option("--sensitivity <z>", "robust z-score threshold", "3").option("--field <path>", "service metadata field")
    .option("--level <level>", "event level to watch", "ERROR").option("--json")
    .action(async (files: string[], options: { bucket: string; sensitivity: string; field?: string; level: string; json?: boolean }) => {
      try {
        const bucket = parseDurationMs(options.bucket);
        const sensitivity = Number(options.sensitivity);
        if (!bucket) throw new Error("invalid --bucket duration");
        if (!Number.isFinite(sensitivity) || sensitivity <= 0) throw new Error("--sensitivity must be positive");
        const level = options.level.toUpperCase() as LogEntry["level"];
        if (!["ERROR", "WARN", "INFO", "DEBUG", "UNKNOWN"].includes(level)) throw new Error("invalid --level");
        const rows = detectServiceSpikes((await readLogFiles(files)).entries, bucket, sensitivity, options.field, level);
        if (options.json) console.log(JSON.stringify(rows, null, 2));
        else if (!rows.length) console.log("no per-service anomalies detected");
        else for (const row of rows) for (const spike of row.spikes)
          console.log(`${row.service}\t${spike.from.toISOString()}\t${spike.count} events\tz=${spike.score}`);
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
