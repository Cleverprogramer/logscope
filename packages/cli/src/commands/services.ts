import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { makeFilter, type LevelFilterOptions } from "../filter.js";
import { streamSummary } from "../stream.js";
import { serviceSummaries } from "../analysis/performance.js";

export function registerServicesCommand(program: Command) {
  program.command("services").description("Compare traffic, latency and errors by service")
    .argument("<files...>").option("--field <path>", "metadata field containing the service name")
    .option("--level <levels>").option("--where <query>", "structured filter expression")
    .option("--grep <pattern>").option("--after <when>").option("--before <when>")
    .option("--json").action(async (files: string[], options: LevelFilterOptions & { field?: string; json?: boolean; stream?: boolean }) => {
      try {
        const rows = options.stream
          ? (await streamSummary(files, { matches: makeFilter(options), includeServices: true, serviceField: options.field })).services
          : serviceSummaries((await readLogFiles(files)).entries.filter(makeFilter(options)), options.field);
        if (options.json) console.log(JSON.stringify(rows, null, 2));
        else {
          console.log("service\tlines\terrors\terror %\tp95 ms\tdurations");
          for (const row of rows) console.log([row.service, row.lines, row.errors,
            row.errorRate === null ? "n/a" : (row.errorRate * 100).toFixed(2), row.latency.p95 ?? "n/a", row.latency.count].join("\t"));
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
