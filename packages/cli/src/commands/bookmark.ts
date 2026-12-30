import type { Command } from "commander";
import { DEFAULT_BOOKMARKS_FILE, readBookmarks, removeBookmark } from "../bookmarks.js";
import { entryCsv, entryJsonl } from "../csv.js";
import { makeFilter } from "../filter.js";

export function registerBookmarkCommand(program: Command) {
  const command = program.command("bookmark").description("Inspect saved dashboard bookmarks");
  const fail = (error: unknown) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; };
  command.command("export").option("--file <path>", "bookmarks file", DEFAULT_BOOKMARKS_FILE)
    .option("--format <format>", "csv or jsonl", "jsonl").option("--where <query>", "filter bookmarked entries")
    .action(async (options: { file: string; format: string; where?: string }) => {
      try {
        if (!["csv", "jsonl"].includes(options.format)) throw new Error("--format must be csv or jsonl");
        const entries = (await readBookmarks(options.file, true)).map(b => b.entry).filter(makeFilter(options));
        const rows = options.format === "csv" ? entryCsv(entries) : entryJsonl(entries);
        for (const row of rows) process.stdout.write(row);
      } catch (error) { fail(error); }
    });
  command.command("list").option("--file <path>", "bookmarks file", DEFAULT_BOOKMARKS_FILE).option("--json")
    .action(async (options: { file: string; json?: boolean }) => {
      try {
        const items = await readBookmarks(options.file, true);
        if (options.json) console.log(JSON.stringify(items, null, 2));
        else for (const item of items) console.log(`${item.id} ${item.entry.timestamp?.toISOString() ?? "?"} ${item.entry.level} ${item.entry.message}`);
      } catch (error) { fail(error); }
    });
  command.command("remove <id>").option("--file <path>", "bookmarks file", DEFAULT_BOOKMARKS_FILE)
    .action(async (id: string, options: { file: string }) => {
      try { await removeBookmark(options.file, id); } catch (error) { fail(error); }
    });
}
