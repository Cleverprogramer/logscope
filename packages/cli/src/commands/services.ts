import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { makeFilter, type LevelFilterOptions } from "../filter.js";
import { streamSummary } from "../stream.js";
import { serviceSummaries } from "../analysis/performance.js";
import { readFile } from "node:fs/promises";
import { collectStringOption } from "./option-collectors.js";

export async function readServiceMap(path?: string): Promise<Record<string, string>> {
  if (!path) return {};
  const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
      Object.entries(parsed).some(([key, value]) => !key.trim() || typeof value !== "string" || !value.trim())) {
    throw new Error("service map must be a JSON object of non-empty names to non-empty names");
  }
  return parsed as Record<string, string>;
}

export function registerServicesCommand(program: Command) {
  program.command("services").description("Compare traffic, latency and errors by service")
    .argument("<files...>").option("--field <path>", "metadata field containing the service name")
    .option("--map <path>", "JSON object mapping source service names to canonical names")
    .option("--level <levels>").option("--where <query>", "structured filter expression")
    .option("--grep <pattern>").option("--after <when>").option("--before <when>")
    .option("--json").option("--stream", "process logs with bounded memory")
    .option("--exclude <glob>", "exclude matching input files; repeat or comma-separate", collectStringOption, [])
    .action(async (files: string[], options: LevelFilterOptions & { field?: string; map?: string; json?: boolean; stream?: boolean; exclude: string[] }) => {
      try {
        const serviceMap = await readServiceMap(options.map);
        const rows = options.stream
          ? (await streamSummary(files, { matches: makeFilter(options), includeServices: true, serviceField: options.field, serviceMap, exclude: options.exclude })).services
          : serviceSummaries((await readLogFiles(files, { exclude: options.exclude })).entries.filter(makeFilter(options)), options.field, serviceMap);
        if (options.json) console.log(JSON.stringify(rows, null, 2));
        else {
          console.log("service\tlines\terrors\terror %\tp95 ms\tdurations");
          for (const row of rows) console.log([row.service, row.lines, row.errors,
            row.errorRate === null ? "n/a" : (row.errorRate * 100).toFixed(2), row.latency.p95 ?? "n/a", row.latency.count].join("\t"));
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
