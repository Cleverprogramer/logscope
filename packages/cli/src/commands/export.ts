import type { Command } from "commander";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { readLogFiles } from "../reader.js";
import { makeFilter, type LevelFilterOptions } from "../filter.js";
import { entryCsv, groupCsv, serviceCsv } from "../csv.js";
import { redactEntries } from "../redaction.js";

export function registerExportCommand(program: Command) {
  program.command("export").description("Export filtered entries or summaries as CSV")
    .argument("<files...>").option("--kind <kind>", "entries, groups or services", "entries")
    .option("--fields <names>", "comma separated entry fields, including metadata.path")
    .option("-o <path>", "write to a file instead of stdout")
    .option("--level <levels>").option("--where <query>", "structured filter expression")
    .option("--grep <pattern>").option("--after <when>").option("--before <when>")
    .option("--redact", "mask common credentials and email addresses in exported entries")
    .action(async (files: string[], options: LevelFilterOptions & { kind: string; fields?: string; o?: string; redact?: boolean }) => {
      try {
        if (!["entries", "groups", "services"].includes(options.kind)) throw new Error("invalid --kind");
        if (options.fields && options.kind !== "entries") throw new Error("--fields requires --kind entries");
        const selected = (await readLogFiles(files)).entries.filter(makeFilter(options));
        const entries = options.redact ? redactEntries(selected) : selected;
        const rows = options.kind === "groups" ? groupCsv(entries) : options.kind === "services" ? serviceCsv(entries)
          : entryCsv(entries, options.fields?.split(",").map(f => f.trim()));
        const output = options.o ? createWriteStream(options.o) : process.stdout;
        await pipeline(Readable.from(rows), output, { end: Boolean(options.o) });
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
