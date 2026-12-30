import type { Command } from "commander";
import { rotationHistory } from "../rotation.js";

export function registerRotationCommand(program: Command) {
  program.command("rotation <path>").description("Summarize a log and its numbered rotations")
    .option("--json").action(async (path: string, options: { json?: boolean }) => {
      try {
        const rows = await rotationHistory(path);
        if (options.json) console.log(JSON.stringify(rows, null, 2));
        else {
          console.log("file\tlines\tfirst\tlast\tgap ms\tmissing generations");
          for (const row of rows) console.log([row.path, row.lines, row.first ?? "?", row.last ?? "?", row.gapFromPreviousMs ?? "?", row.missingGenerations].join("\t"));
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
