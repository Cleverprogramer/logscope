import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { diagnoseEntries, streamDiagnose } from "../analysis/diagnostics.js";

export function registerDoctorCommand(program: Command) {
  program.command("doctor").description("Diagnose detected formats and unparsed lines")
    .argument("<files...>").option("--samples <n>", "maximum unparsed examples per file", "5")
    .option("--fail-above <percent>", "return exit code 1 above this unparsed percentage")
    .option("--stream", "count formats and unparsed lines with bounded memory")
    .option("--max-sources <n>", "maximum per-source summaries retained", "1000")
    .option("--exclude <glob>", "exclude input paths, repeat or comma separate", collect, [])
    .option("--json").action(async (files: string[], options: { samples: string; failAbove?: string; exclude?: string[]; stream?: boolean; maxSources: string; json?: boolean }) => {
      try {
        const sampleLimit = Number(options.samples);
        if (!Number.isSafeInteger(sampleLimit) || sampleLimit < 0 || sampleLimit > 100)
          throw new Error("--samples must be between 0 and 100");
        const threshold = options.failAbove === undefined ? undefined : Number(options.failAbove);
        if (threshold !== undefined && (!Number.isFinite(threshold) || threshold < 0 || threshold > 100))
          throw new Error("--fail-above must be between 0 and 100");
        const diagnostics = options.stream
          ? await streamDiagnose(files, sampleLimit, Number(options.maxSources), undefined, options.exclude)
          : diagnoseEntries((await readLogFiles(files, { exclude: options.exclude })).entries, sampleLimit);
        if (options.json) console.log(JSON.stringify(diagnostics, null, 2));
        else for (const file of diagnostics) {
          console.log(file.source + " · " + file.format + " · " + file.entries + " entries · " +
            file.unparsed + " unparsed (" + file.unparsedPercent.toFixed(2) + "%)");
          for (const sample of file.samples) console.log("  sample: " + sample);
        }
        process.exitCode = threshold !== undefined && diagnostics.some(file => file.unparsedPercent > threshold) ? 1 : 0;
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 2; }
    });
}

function collect(value: string, previous: string[]): string[] {
  previous.push(value);
  return previous;
}
