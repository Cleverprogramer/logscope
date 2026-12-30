import type { Command } from "commander";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { readLogFiles } from "../reader.js";
import { makeFilter, type LevelFilterOptions } from "../filter.js";
import { entryCsv, entryJsonl, groupCsv, serviceCsv, streamEntryCsv, streamEntryJsonl, streamGroupCsv, streamServiceCsv } from "../csv.js";
import { redactEntries } from "../redaction.js";
import { streamEntries, streamSummary } from "../stream.js";
import { collectStringOption } from "./option-collectors.js";

export function registerExportCommand(program: Command) {
  program.command("export").description("Export filtered entries or summaries as CSV")
    .argument("<files...>").option("--kind <kind>", "entries, groups or services", "entries")
    .option("--fields <names>", "comma separated entry fields, including metadata.path")
    .option("--format <format>", "csv or jsonl", "csv")
    .option("-o <path>", "write to a file instead of stdout")
    .option("--level <levels>").option("--where <query>", "structured filter expression")
    .option("--grep <pattern>").option("--after <when>").option("--before <when>")
    .option("--redact", "mask common credentials and email addresses in exported entries")
    .option("--exclude <glob>", "exclude matching input files; repeat or comma-separate", collectStringOption, [])
    .option("--stream", "stream entry CSV with bounded memory")
    .option("--max-groups <n>", "maximum approximate groups retained in stream mode", "100")
    .option("--max-services <n>", "maximum services retained in stream mode", "10000")
    .action(async (files: string[], options: LevelFilterOptions & { kind: string; fields?: string; format: string; o?: string; redact?: boolean; stream?: boolean; maxGroups: string; maxServices: string; exclude: string[] }) => {
      try {
        if (!["entries", "groups", "services"].includes(options.kind)) throw new Error("invalid --kind");
        if (!["csv", "jsonl"].includes(options.format)) throw new Error("invalid --format; choose csv or jsonl");
        if (options.fields && options.kind !== "entries") throw new Error("--fields requires --kind entries");
        if (options.format === "jsonl" && options.kind !== "entries") throw new Error("--format jsonl requires --kind entries");
        if (options.stream) {
          const matches = makeFilter(options);
          let rows: AsyncIterable<string> | Iterable<string>;
          if (options.kind === "entries") {
            const fields = options.fields?.split(",").map(f => f.trim());
            const source = streamEntries(files, { matches, exclude: options.exclude });
            rows = options.format === "jsonl" ? streamEntryJsonl(source, fields, options.redact)
              : streamEntryCsv(source, fields, options.redact);
          } else if (options.kind === "groups") {
            const maxGroups = Number(options.maxGroups);
            if (!Number.isSafeInteger(maxGroups) || maxGroups < 1) throw new Error("--max-groups must be a positive integer");
            const summary = await streamSummary(files, { matches, groups: maxGroups, exclude: options.exclude });
            rows = streamGroupCsv(summary.groups);
          } else {
            const maxServices = Number(options.maxServices);
            if (!Number.isSafeInteger(maxServices) || maxServices < 1) throw new Error("--max-services must be a positive integer");
            const summary = await streamSummary(files, { matches, includeServices: true, maxServices, exclude: options.exclude });
            rows = streamServiceCsv(summary.services);
          }
          const output = options.o ? createWriteStream(options.o) : process.stdout;
          await pipeline(Readable.from(rows), output, { end: Boolean(options.o) });
          return;
        }
        const selected = (await readLogFiles(files, { exclude: options.exclude })).entries.filter(makeFilter(options));
        const entries = options.redact ? redactEntries(selected) : selected;
        const fields = options.fields?.split(",").map(f => f.trim());
        const rows = options.kind === "groups" ? groupCsv(entries) : options.kind === "services" ? serviceCsv(entries)
          : options.format === "jsonl" ? entryJsonl(entries, fields, options.redact) : entryCsv(entries, fields);
        const output = options.o ? createWriteStream(options.o) : process.stdout;
        await pipeline(Readable.from(rows), output, { end: Boolean(options.o) });
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
