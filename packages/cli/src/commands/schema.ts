import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { compareSchemas, summarizeSchema } from "../analysis/schema.js";

export function registerSchemaCommand(program: Command) {
  program.command("schema").description("Explore metadata fields and compare their types")
    .argument("<files...>").option("--against <file>", "compare with a previous log file")
    .option("--json").action(async (files: string[], options: { against?: string; json?: boolean }) => {
      try {
        if ([...files, ...(options.against ? [options.against] : [])].filter(p => p === "-").length > 1)
          throw new Error("stdin may only be read once");
        const current = summarizeSchema((await readLogFiles(files)).entries);
        const changes = options.against ? compareSchemas(summarizeSchema((await readLogFiles([options.against])).entries), current) : null;
        if (options.json) console.log(JSON.stringify({ current, changes }, null, 2));
        else {
          console.log("field\ttypes\tpresent\tmissing");
          for (const f of current.fields) console.log([f.path, Object.keys(f.types).sort().join("|"), f.present, f.missing].join("\t"));
          if (changes) {
            for (const f of changes.added) console.log("+ " + f.path);
            for (const f of changes.removed) console.log("- " + f.path);
            for (const f of changes.changed) console.log("~ " + f.path + (f.typesChanged ? " types" : "") + (f.missingRateChanged ? " missing rate" : ""));
          }
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
