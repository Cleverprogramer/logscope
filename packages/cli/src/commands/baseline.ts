import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { parseDurationMs } from "../filter.js";
import { compareBaseline, compareSeasonalBaseline, streamCompareBaseline, streamCompareSeasonalBaseline } from "../analysis/baseline.js";
import { makeFilter, type LevelFilterOptions } from "../filter.js";
import { collectStringOption } from "./option-collectors.js";

export function registerBaselineCommand(program: Command) {
  program.command("baseline").description("Compare the latest log window with the preceding equal window")
    .argument("<files...>").option("--window <duration>", "window size, such as 30m", "1h")
    .option("--same-time <days>", "compare with matching UTC time windows from prior days")
    .option("--stream", "scan timestamp windows with bounded memory")
    .option("--exclude <glob>", "exclude matching input files; repeat or comma-separate", collectStringOption, [])
    .option("--level <levels>").option("--where <query>").option("--grep <pattern>").option("--after <when>").option("--before <when>")
    .option("--json", "print JSON").action(async (files: string[], options: LevelFilterOptions & { window: string; sameTime?: string; stream?: boolean; json?: boolean; exclude: string[] }) => {
      try {
        const ms = parseDurationMs(options.window);
        if (!ms) throw new Error("invalid --window duration");
        const matches = makeFilter(options);
        const entries = options.stream ? [] : (await readLogFiles(files, { exclude: options.exclude })).entries.filter(matches);
        if (options.sameTime) {
          const result = options.stream
            ? await streamCompareSeasonalBaseline(files, ms, Number(options.sameTime), matches, options.exclude)
            : compareSeasonalBaseline(entries, ms, Number(options.sameTime));
          if (!result) throw new Error("no timestamped entries");
          if (options.json) { console.log(JSON.stringify(result, null, 2)); return; }
          console.log(`time-aware baseline · latest ${options.window} · ${options.sameTime} prior matching day(s)`);
          console.log(`current: ${result.current.lines} lines · ${result.current.errors} errors · rate ${result.current.errorRate === null ? "n/a" : (result.current.errorRate * 100).toFixed(1) + "%"} · p95 ${result.current.latency.p95 ?? "n/a"} ms`);
          console.log(`reference: ${result.reference.averageLines.toFixed(1)} avg lines · ${result.reference.averageErrors.toFixed(1)} avg errors · populated periods ${result.reference.populatedPeriods}/${result.reference.periods}`);
          return;
        }
        const result = options.stream ? await streamCompareBaseline(files, ms, matches, options.exclude) : compareBaseline(entries, ms);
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
