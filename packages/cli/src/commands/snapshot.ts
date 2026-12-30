import type { Command } from "commander";
import { getConfig } from "../config.js";
import { DEFAULT_QUERIES_FILE } from "../saved-queries.js";
import { createSnapshot, loadSnapshot, type SnapshotFilters } from "../snapshot.js";
import { renderBrief, renderBriefMarkdown } from "./brief.js";
import { collectStringOption } from "./option-collectors.js";

export function registerSnapshotCommand(program: Command): void {
  const command = program.command("snapshot").description("Capture and reopen incident investigations");
  const fail = (error: unknown) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; };
  command.command("create <path> <files...>").description("Save selected entries and findings to a new file")
    .option("--name <name>", "incident name")
    .option("--level <levels>", "filter by level")
    .option("--grep <pattern>", "filter by text or regex")
    .option("--where <query>", "structured filter expression")
    .option("--query <name>", "apply a saved query")
    .option("--queries-file <path>", "saved queries file", DEFAULT_QUERIES_FILE)
    .option("--since <when>", "lower time bound")
    .option("--after <when>", "lower time bound")
    .option("--before <when>", "upper time bound")
    .option("--exclude <glob>", "exclude matching files", collectStringOption, [])
    .action(async (path: string, files: string[], options: SnapshotFilters & { name?: string }) => {
      try {
        const { name, ...filters } = options;
        const snapshot = await createSnapshot(path, files, filters, name, getConfig().severity);
        console.log(`saved ${path} (${snapshot.entries.length} entries)`);
      } catch (error) { fail(error); }
    });
  command.command("show <path>").description("Show saved findings")
    .option("--json", "output snapshot data")
    .option("--markdown", "render findings as Markdown")
    .option("--entries", "include captured entries in JSON output")
    .action(async (path: string, options: { json?: boolean; markdown?: boolean; entries?: boolean }) => {
      try {
        if (options.entries && !options.json) throw new Error("--entries requires --json");
        const snapshot = await loadSnapshot(path);
        if (options.json) {
          const { entries, ...summary } = snapshot;
          console.log(JSON.stringify(options.entries ? snapshot : summary, null, 2));
        } else if (options.markdown) console.log(renderBriefMarkdown(snapshot.name, snapshot.findings));
        else console.log(renderBrief(snapshot.name, snapshot.findings).join("\n"));
      } catch (error) { fail(error); }
    });
}
