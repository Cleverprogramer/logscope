import type { Command } from "commander";
import { DEFAULT_QUERIES_FILE } from "../saved-queries.js";
import { readCommand, type ReadOptions } from "./read.js";
import { collectStringOption } from "./option-collectors.js";
import { mergeTimeline } from "../merge-stream.js";
import { makeFilter } from "../filter.js";
import { resolveQuery } from "../saved-queries.js";
import { assertTimeZone, formatEntry, formatEntryJson } from "../format.js";
import { getDisplayTimeZone } from "../time-display.js";
import { redactEntries } from "../redaction.js";
import { once } from "node:events";
import { applyConfigDefaults, getConfig } from "../config.js";

export function registerTimelineCommand(program: Command): void {
  program.command("timeline")
    .description("Show entries from multiple sources in timestamp order")
    .argument("<files...>", "log files, globs or - for stdin")
    .option("--level <levels>", "filter by level")
    .option("--grep <pattern>", "filter by text or regex")
    .option("--where <query>", "structured filter expression")
    .option("--query <name>", "apply a saved query")
    .option("--queries-file <path>", "saved queries file", DEFAULT_QUERIES_FILE)
    .option("--since <when>", "lower time bound")
    .option("--after <when>", "lower time bound")
    .option("--before <when>", "upper time bound")
    .option("--tz <zone>", "display timestamps in an IANA timezone")
    .option("--out <format>", "text or jsonl", "text")
    .option("--format <template>", "custom log format")
    .option("--exclude <glob>", "exclude matching files", collectStringOption, [])
    .option("--newest-first", "show newest timed entries first")
    .option("--stream", "merge sources that are individually sorted by timestamp")
    .option("--redact", "mask rendered values")
    .action(async (files: string[], options: ReadOptions) => {
      try {
        if (!options.stream) { await readCommand(files, options, true); return; }
        const explicitTz = options.tz;
        options = applyConfigDefaults(options, getConfig());
        if (options.newestFirst) throw new Error("--newest-first cannot be used with --stream");
        if (options.out && !["text", "jsonl"].includes(options.out)) throw new Error("--out must be text or jsonl");
        const zone = explicitTz ?? getDisplayTimeZone() ?? options.tz;
        const tz = zone ? assertTimeZone(zone) : undefined;
        const matches = makeFilter({ ...options, where: await resolveQuery(options) });
        for await (const entry of mergeTimeline(files, { exclude: options.exclude, formatTemplate: options.format, matches })) {
          const row = options.redact ? redactEntries([entry])[0]! : entry;
          const line = options.out === "jsonl" ? formatEntryJson(row) : formatEntry(row, tz, { showSource: true });
          if (!process.stdout.write(line + "\n")) await once(process.stdout, "drain");
        }
      }
      catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
