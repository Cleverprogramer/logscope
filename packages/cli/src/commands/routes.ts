import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { makeFilter, type LevelFilterOptions } from "../filter.js";
import { routeBreakdowns, routeSummaries, streamRouteBreakdowns, streamRouteSummaries } from "../analysis/routes.js";
import { collectStringOption } from "./option-collectors.js";

export function registerRoutesCommand(program: Command) {
  program.command("routes").description("Break down request volume, errors and latency by route")
    .argument("<files...>").option("--field <path>", "metadata field containing the route")
    .option("--by-service", "group routes independently by service").option("--service-field <path>", "service metadata field")
    .option("--by-status", "group routes independently by response status").option("--status-field <path>", "HTTP status metadata field")
    .option("--stream", "analyze large logs with bounded memory").option("--max-routes <n>", "maximum distinct routes in stream mode", "10000")
    .option("--where <query>", "structured filter expression").option("--level <levels>")
    .option("--grep <pattern>").option("--after <when>").option("--before <when>").option("--json")
    .option("--exclude <glob>", "exclude matching input files; repeat or comma-separate", collectStringOption, [])
    .action(async (files: string[], options: LevelFilterOptions & { field?: string; serviceField?: string; statusField?: string; byService?: boolean; byStatus?: boolean; json?: boolean; stream?: boolean; maxRoutes: string; exclude: string[] }) => {
      try {
        const matches = makeFilter(options);
        const dimensions = { routeField: options.field, serviceField: options.serviceField, statusField: options.statusField,
          byService: options.byService, byStatus: options.byStatus };
        const rows = options.stream
          ? options.byService || options.byStatus
            ? await streamRouteBreakdowns(files, dimensions, Number(options.maxRoutes), matches, options.exclude)
            : await streamRouteSummaries(files, options.field, Number(options.maxRoutes), matches, options.exclude)
          : options.byService || options.byStatus
            ? routeBreakdowns((await readLogFiles(files, { exclude: options.exclude })).entries.filter(matches), dimensions)
            : routeSummaries((await readLogFiles(files, { exclude: options.exclude })).entries.filter(matches), options.field);
        if (options.json) console.log(JSON.stringify(rows, null, 2));
        else {
          console.log([options.byService && "service", "route", options.byStatus && "status", "lines", "errors", "error %", "p95 ms", "durations"].filter(Boolean).join("\t"));
          for (const row of rows) console.log(["service" in row ? row.service : undefined, row.route, "status" in row ? row.status : undefined, row.lines, row.errors,
            row.errorRate === null ? "n/a" : (row.errorRate * 100).toFixed(2), row.latency.p95 ?? "n/a", row.latency.count].join("\t"));
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
