import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { calculateLatencySloBurn, calculateSloBurn, streamLatencySloBurn, streamSloBurn } from "../analysis/slo.js";
import { makeFilter, parseDurationMs, type LevelFilterOptions } from "../filter.js";
import { collectStringOption } from "./option-collectors.js";

export function registerSloCommand(program: Command) {
  program.command("slo").description("Calculate error budget burn for timestamped logs")
    .argument("<files...>").option("--target <percent>", "availability target, such as 99.9")
    .option("--latency-target <percent>", "fraction of duration samples that must meet the latency threshold")
    .option("--latency-threshold-ms <n>", "maximum latency counted as good for the latency SLO")
    .option("--window <duration>", "burn window; repeat for multiple windows", collect, ["1h", "6h"])
    .option("--stream", "scan sources twice with bounded memory")
    .option("--exclude <glob>", "exclude matching input files; repeat or comma-separate", collectStringOption, [])
    .option("--level <levels>").option("--where <query>").option("--grep <pattern>").option("--after <when>").option("--before <when>")
    .option("--json", "print JSON")
    .action(async (files: string[], options: LevelFilterOptions & { target?: string; latencyTarget?: string; latencyThresholdMs?: string; window: string[]; stream?: boolean; json?: boolean; exclude: string[] }) => {
      try {
        if (options.target === undefined && options.latencyTarget === undefined) throw new Error("provide --target or --latency-target");
        if (options.latencyTarget !== undefined && options.latencyThresholdMs === undefined) throw new Error("--latency-target requires --latency-threshold-ms");
        if (options.latencyTarget === undefined && options.latencyThresholdMs !== undefined) throw new Error("--latency-threshold-ms requires --latency-target");
        const target = options.target === undefined ? undefined : Number(options.target);
        const latencyTarget = options.latencyTarget === undefined ? undefined : Number(options.latencyTarget);
        const latencyThreshold = options.latencyThresholdMs === undefined ? undefined : Number(options.latencyThresholdMs);
        const windows = options.window.map(value => {
          const parsed = parseDurationMs(value);
          if (!parsed) throw new Error(`invalid SLO window: ${value}`);
          return parsed;
        });
        const matches = makeFilter(options);
        let entries: Awaited<ReturnType<typeof readLogFiles>>["entries"] | undefined;
        if (!options.stream) entries = (await readLogFiles(files, { exclude: options.exclude })).entries.filter(matches);
        const rows = target === undefined ? undefined : options.stream
          ? await streamSloBurn(files, target, windows, matches, options.exclude) : calculateSloBurn(entries!, target, windows);
        const latencyRows = latencyTarget === undefined ? undefined : options.stream
          ? await streamLatencySloBurn(files, latencyTarget, latencyThreshold!, windows, matches, options.exclude)
          : calculateLatencySloBurn(entries!, latencyTarget, latencyThreshold!, windows);
        if (options.json) console.log(JSON.stringify(latencyRows ? { availability: rows, latency: latencyRows } : rows, null, 2));
        else {
          if (rows) {
            console.log(`availability SLO target ${target}% · allowed error rate ${((100 - target!)).toFixed(3)}%`);
            console.log("window\trequests\terrors\terror %\tbudget burn\tstatus");
            for (const row of rows) console.log([options.window[rows.indexOf(row)], row.total, row.bad,
              (row.observedErrorRate * 100).toFixed(3), `${row.burnRate.toFixed(2)}x`, row.status].join("\t"));
          }
          if (latencyRows) {
            console.log(`latency SLO target ${latencyTarget}% · threshold ${latencyThreshold} ms · allowed slow rate ${((100 - latencyTarget!)).toFixed(3)}%`);
            console.log("window\tsamples\tslow\tslow %\tp95 ms\tbudget burn\tstatus");
            for (const row of latencyRows) console.log([options.window[latencyRows.indexOf(row)], row.total, row.bad,
              (row.observedLatencyErrorRate * 100).toFixed(3), row.p95Ms ?? "n/a", `${row.burnRate.toFixed(2)}x`, row.status].join("\t"));
          }
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}

function collect(value: string, previous: string[]): string[] { previous.push(value); return previous; }
