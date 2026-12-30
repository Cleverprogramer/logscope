import type { Command } from "commander";
import { BUILTIN_PRESETS, DEFAULT_PRESETS_FILE, getPreset, readPresets, removePreset, savePreset } from "../presets.js";

export function registerPresetCommand(program: Command) {
  const command = program.command("preset").description("Manage reusable parser formats");
  const fail = (error: unknown) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; };
  command.command("save <name>").requiredOption("--format <template>").option("--file <path>", "presets file", DEFAULT_PRESETS_FILE)
    .option("--replace", "replace an existing preset").action(async (name: string, options: { format: string; file: string; replace?: boolean }) => {
      try { await savePreset(options.file, name, options.format, options.replace); console.log("saved " + name); } catch (error) { fail(error); }
    });
  command.command("list").option("--file <path>", "presets file", DEFAULT_PRESETS_FILE).action(async (options: { file: string }) => {
    try { console.log(JSON.stringify({ ...BUILTIN_PRESETS, ...await readPresets(options.file, true) }, null, 2)); } catch (error) { fail(error); }
  });
  command.command("show <name>").option("--file <path>", "presets file", DEFAULT_PRESETS_FILE).action(async (name: string, options: { file: string }) => {
    try { console.log(await getPreset(options.file, name)); } catch (error) { fail(error); }
  });
  command.command("remove <name>").option("--file <path>", "presets file", DEFAULT_PRESETS_FILE).action(async (name: string, options: { file: string }) => {
    try { await removePreset(options.file, name); } catch (error) { fail(error); }
  });
}
