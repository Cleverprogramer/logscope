import type { Command } from "commander";
import { runBatch } from "../batch.js";

export function registerBatchCommand(program: Command) {
  program.command("batch <file>").description("Run analyses from a JSON jobs file")
    .action(async (file: string) => {
      try {
        const results = await runBatch(file);
        console.log(JSON.stringify(results, null, 2));
        if (results.some(result => "error" in result)) process.exitCode = 1;
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
