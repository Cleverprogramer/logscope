import type { Command } from "commander";
import { DEFAULT_QUERIES_FILE, getQuery, readQueries, removeQuery, saveQuery } from "../saved-queries.js";
import { makeFilter } from "../filter.js";
import { streamEntries } from "../stream.js";
import { collectStringOption } from "./option-collectors.js";

export function registerQueryCommand(program: Command): void {
  const command = program.command("query").description("Manage named log filters");
  const fail = (error: unknown) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; };
  command.command("test <name> <files...>").description("Count matches for a saved query")
    .option("--file <path>", "queries file", DEFAULT_QUERIES_FILE).option("--limit <n>", "maximum example entries", "5")
    .option("--exclude <glob>", "exclude matching files", collectStringOption, [])
    .action(async (name: string, files: string[], options: { file: string; limit: string; exclude: string[] }) => {
      try {
        const limit = Number(options.limit);
        if (!Number.isSafeInteger(limit) || limit < 0 || limit > 1000) throw new Error("--limit must be between 0 and 1000");
        const expression = await getQuery(options.file, name);
        let count = 0;
        const examples = [];
        for await (const entry of streamEntries(files, { matches: makeFilter({ where: expression }), exclude: options.exclude })) {
          count++;
          if (examples.length < limit) examples.push(entry);
        }
        console.log(JSON.stringify({ name, expression, count, examples }, null, 2));
      } catch (error) { fail(error); }
    });
  command.command("save <name> <expression>").option("--file <path>", "queries file", DEFAULT_QUERIES_FILE)
    .option("--replace", "replace an existing query").action(async (name: string, expression: string, options: { file: string; replace?: boolean }) => {
      try { await saveQuery(options.file, name, expression, options.replace); console.log(`saved ${name}`); } catch (error) { fail(error); }
    });
  command.command("list").option("--file <path>", "queries file", DEFAULT_QUERIES_FILE).action(async (options: { file: string }) => {
    try { console.log(JSON.stringify(await readQueries(options.file, true), null, 2)); } catch (error) { fail(error); }
  });
  command.command("show <name>").option("--file <path>", "queries file", DEFAULT_QUERIES_FILE).action(async (name: string, options: { file: string }) => {
    try { console.log(await getQuery(options.file, name)); } catch (error) { fail(error); }
  });
  command.command("remove <name>").option("--file <path>", "queries file", DEFAULT_QUERIES_FILE).action(async (name: string, options: { file: string }) => {
    try { await removeQuery(options.file, name); } catch (error) { fail(error); }
  });
}
