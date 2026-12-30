import type { Command } from "commander";
import { DEFAULT_BOOKMARKS_FILE, readBookmarks, removeBookmark } from "../bookmarks.js";

export function registerBookmarkCommand(program: Command) {
  const command = program.command("bookmark").description("Inspect saved dashboard bookmarks");
  const fail = (error: unknown) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; };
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
