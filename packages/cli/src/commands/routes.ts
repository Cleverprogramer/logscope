import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { makeFilter, type LevelFilterOptions } from "../filter.js";
import { routeSummaries, streamRouteSummaries } from "../analysis/routes.js";

export function registerRoutesCommand(program: Command) {
  program.command("routes").description("Break down request volume, errors and latency by route")
    .argument("<files...>").option("--field <path>", "metadata field containing the route")
    .option("--stream", "analyze large logs with bounded memory").option("--max-routes <n>", "maximum distinct routes in stream mode", "10000")
    .option("--where <query>", "structured filter expression").option("--level <levels>")
    .option("--grep <pattern>").option("--after <when>").option("--before <when>").option("--json")
    .action(async (files: string[], options: LevelFilterOptions & { field?: string; json?: boolean; stream?: boolean; maxRoutes: string }) => {
      try {
        const matches = makeFilter(options);
        const rows = options.stream
          ? await streamRouteSummaries(files, options.field, Number(options.maxRoutes), matches)
          : routeSummaries((await readLogFiles(files)).entries.filter(matches), options.field);
        if (options.json) console.log(JSON.stringify(rows, null, 2));
        else {
          console.log("route\tlines\terrors\terror %\tp95 ms\tdurations");
          for (const row of rows) console.log([row.route, row.lines, row.errors,
            row.errorRate === null ? "n/a" : (row.errorRate * 100).toFixed(2), row.latency.p95 ?? "n/a", row.latency.count].join("\t"));
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
