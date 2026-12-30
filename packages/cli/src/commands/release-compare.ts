import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { compareReleases } from "../analysis/releases.js";
import { collectStringOption } from "./option-collectors.js";

export function registerReleaseCompareCommand(program: Command) {
  program.command("release-compare").description("Compare performance across deployment releases")
    .argument("<files...>").option("--field <path>", "release metadata field", "release")
    .option("--baseline <name>", "baseline release label").option("--candidate <name>", "candidate release label")
    .option("--exclude <glob>", "exclude matching input files; repeat or comma-separate", collectStringOption, [])
    .option("--json", "print JSON").action(async (files: string[], options: { field: string; baseline?: string; candidate?: string; json?: boolean; exclude: string[] }) => {
      try {
        const result = compareReleases((await readLogFiles(files, { exclude: options.exclude })).entries, options.field, options.baseline, options.candidate);
        if (options.json) console.log(JSON.stringify(result, null, 2));
        else console.log(`${result.baseline.release} → ${result.candidate.release}\n` +
          `p95: ${result.baseline.latency.p95 ?? "n/a"} → ${result.candidate.latency.p95 ?? "n/a"} ms (${formatChange(result.changes.p95Percent)})\n` +
          `error rate: ${percent(result.baseline.errorRate)} → ${percent(result.candidate.errorRate)} (${formatChange(result.changes.errorRatePoints, " points")})`);
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}

function percent(value: number | null) { return value === null ? "n/a" : `${(value * 100).toFixed(2)}%`; }
function formatChange(value: number | null, suffix = "%") { return value === null ? "n/a" : `${value === Infinity ? "+∞" : `${value > 0 ? "+" : ""}${value.toFixed(1)}`}${suffix}`; }
