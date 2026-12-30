import type { Command } from "commander";
import { expandPaths, excludePaths } from "../reader.js";
import { makeFilter, type LevelFilterOptions } from "../filter.js";
import { scanLogs } from "../stream.js";

export function registerScanCommand(program: Command) {
  program.command("scan").description("Summarize large logs using bounded memory")
    .argument("<files...>").option("--groups <n>", "maximum tracked message groups", "100")
    .option("--format <template>", "custom line format").option("--level <levels>")
    .option("--where <query>", "structured filter expression")
    .option("--grep <pattern>").option("--after <when>").option("--before <when>")
    .option("--exclude <glob>", "exclude input paths, repeat or comma separate", collect, [])
    .option("--json")
    .action(async (files: string[], options: LevelFilterOptions & { groups: string; format?: string; json?: boolean; exclude?: string[] }) => {
      try {
        const paths = excludePaths((await Promise.all(files.map(expandPaths))).flat(), options.exclude);
        const result = await scanLogs(paths, Number(options.groups), options.format, makeFilter(options));
        if (options.json) console.log(JSON.stringify(result, null, 2));
        else {
          console.log(result.lines + " lines · " + result.entries + " entries · " + result.unparsed + " unparsed");
          console.log(JSON.stringify(result.levels));
          for (const row of result.groups) console.log("~" + row.count + " (error ≤ " + row.error + ") " + row.level + " " + row.sample);
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}

function collect(value: string, previous: string[]): string[] {
  previous.push(value);
  return previous;
}
