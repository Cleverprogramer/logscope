import type { Command } from "commander";
import { compareWindows, pivotEntries, profileFields, qualityProfile, sampleEntries } from "../analysis/exploration.js";
import { makeFilter, parseTimeBound, type LevelFilterOptions } from "../filter.js";
import { streamEntries } from "../stream.js";
import { formatEntryJson } from "../format.js";
import { collectStringOption } from "./option-collectors.js";

type Options = LevelFilterOptions & { exclude?: string[] };

function filters(command: Command): Command {
  return command.option("--level <levels>").option("--where <query>").option("--grep <pattern>")
    .option("--after <when>").option("--before <when>")
    .option("--exclude <glob>", "exclude matching files", collectStringOption, []);
}

function entries(files: string[], options: Options) {
  return streamEntries(files, { matches: makeFilter(options), exclude: options.exclude });
}

function fail(error: unknown) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }

export function registerExploreCommands(program: Command) {
  filters(program.command("pivot <files...>").description("Count entries by two fields"))
    .requiredOption("--row <field>", "row field").requiredOption("--column <field>", "column field")
    .option("--max-cells <n>", "maximum distinct cells", "1000")
    .action(async (files: string[], options: Options & { row: string; column: string; maxCells: string }) => {
      try { console.log(JSON.stringify(await pivotEntries(entries(files, options), options.row, options.column, Number(options.maxCells)), null, 2)); }
      catch (error) { fail(error); }
    });
  filters(program.command("sample <files...>").description("Sample entries with a reproducible seed"))
    .option("--count <n>", "sample size", "100").option("--seed <n>", "integer seed", "1")
    .action(async (files: string[], options: Options & { count: string; seed: string }) => {
      try {
        for (const entry of await sampleEntries(entries(files, options), Number(options.count), Number(options.seed)))
          console.log(formatEntryJson(entry));
      } catch (error) { fail(error); }
    });
  filters(program.command("quality <files...>").description("Profile timestamps and parsing quality per source"))
    .action(async (files: string[], options: Options) => {
      try { console.log(JSON.stringify(await qualityProfile(entries(files, options)), null, 2)); }
      catch (error) { fail(error); }
    });
  filters(program.command("fields <files...>").description("Profile metadata field coverage and values"))
    .option("--max-fields <n>", "maximum fields", "100").option("--max-values <n>", "values retained per field", "20")
    .action(async (files: string[], options: Options & { maxFields: string; maxValues: string }) => {
      try { console.log(JSON.stringify(await profileFields(entries(files, options), Number(options.maxFields), Number(options.maxValues)), null, 2)); }
      catch (error) { fail(error); }
    });
  filters(program.command("compare-windows <files...>").description("Compare two nonoverlapping time windows"))
    .requiredOption("--baseline-start <time>").requiredOption("--baseline-end <time>")
    .requiredOption("--current-start <time>").requiredOption("--current-end <time>")
    .action(async (files: string[], options: Options & { baselineStart: string; baselineEnd: string; currentStart: string; currentEnd: string }) => {
      try {
        const now = new Date();
        const bounds = [options.baselineStart, options.baselineEnd, options.currentStart, options.currentEnd]
          .map(value => parseTimeBound(value, "window", now).getTime()) as [number, number, number, number];
        console.log(JSON.stringify(await compareWindows(entries(files, options), bounds), null, 2));
      } catch (error) { fail(error); }
    });
}
