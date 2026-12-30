import type { Command } from "commander";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { readLogFiles } from "../reader.js";
import { makeFilter, type LevelFilterOptions } from "../filter.js";
import { entryCsv, entryJsonl, groupCsv, serviceCsv, streamEntryCsv, streamEntryJsonl } from "../csv.js";
import { redactEntries } from "../redaction.js";
import { streamEntries } from "../stream.js";

export function registerExportCommand(program: Command) {
  program.command("export").description("Export filtered entries or summaries as CSV")
    .argument("<files...>").option("--kind <kind>", "entries, groups or services", "entries")
    .option("--fields <names>", "comma separated entry fields, including metadata.path")
    .option("--format <format>", "csv or jsonl", "csv")
    .option("-o <path>", "write to a file instead of stdout")
    .option("--level <levels>").option("--where <query>", "structured filter expression")
    .option("--grep <pattern>").option("--after <when>").option("--before <when>")
    .option("--redact", "mask common credentials and email addresses in exported entries")
    .option("--stream", "stream entry CSV with bounded memory")
    .action(async (files: string[], options: LevelFilterOptions & { kind: string; fields?: string; format: string; o?: string; redact?: boolean; stream?: boolean }) => {
      try {
        if (!["entries", "groups", "services"].includes(options.kind)) throw new Error("invalid --kind");
        if (!["csv", "jsonl"].includes(options.format)) throw new Error("invalid --format; choose csv or jsonl");
        if (options.fields && options.kind !== "entries") throw new Error("--fields requires --kind entries");
        if (options.format === "jsonl" && options.kind !== "entries") throw new Error("--format jsonl requires --kind entries");
        if (options.stream && options.kind !== "entries") throw new Error("--stream currently requires --kind entries");
        if (options.stream) {
          const fields = options.fields?.split(",").map(f => f.trim());
          const source = streamEntries(files, { matches: makeFilter(options) });
          const rows = options.format === "jsonl" ? streamEntryJsonl(source, fields, options.redact)
            : streamEntryCsv(source, fields, options.redact);
          const output = options.o ? createWriteStream(options.o) : process.stdout;
          await pipeline(Readable.from(rows), output, { end: Boolean(options.o) });
          return;
        }
        const selected = (await readLogFiles(files)).entries.filter(makeFilter(options));
        const entries = options.redact ? redactEntries(selected) : selected;
        const fields = options.fields?.split(",").map(f => f.trim());
        const rows = options.kind === "groups" ? groupCsv(entries) : options.kind === "services" ? serviceCsv(entries)
          : options.format === "jsonl" ? entryJsonl(entries, fields, options.redact) : entryCsv(entries, fields);
        const output = options.o ? createWriteStream(options.o) : process.stdout;
        await pipeline(Readable.from(rows), output, { end: Boolean(options.o) });
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
