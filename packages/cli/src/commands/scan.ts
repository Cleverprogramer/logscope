import type { Command } from "commander";
import { expandPaths } from "../reader.js";
import { scanLogs } from "../stream.js";

export function registerScanCommand(program: Command) {
  program.command("scan").description("Summarize large logs using bounded memory")
    .argument("<files...>").option("--groups <n>", "maximum tracked message groups", "100")
    .option("--format <template>", "custom line format").option("--json")
    .action(async (files: string[], options: { groups: string; format?: string; json?: boolean }) => {
      try {
        const paths = (await Promise.all(files.map(expandPaths))).flat();
        const result = await scanLogs(paths, Number(options.groups), options.format);
        if (options.json) console.log(JSON.stringify(result, null, 2));
        else {
          console.log(result.lines + " lines · " + result.entries + " entries · " + result.unparsed + " unparsed");
          console.log(JSON.stringify(result.levels));
          for (const row of result.groups) console.log("~" + row.count + " (error ≤ " + row.error + ") " + row.level + " " + row.sample);
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
