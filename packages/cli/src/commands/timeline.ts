import type { Command } from "commander";
import { DEFAULT_QUERIES_FILE } from "../saved-queries.js";
import { readCommand, type ReadOptions } from "./read.js";
import { collectStringOption } from "./option-collectors.js";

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
    .action(async (files: string[], options: ReadOptions) => {
      try { await readCommand(files, options, true); }
      catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
