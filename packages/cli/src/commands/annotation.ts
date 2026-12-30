import type { Command } from "commander";
import { addAnnotation, readAnnotations, removeAnnotation } from "../annotations.js";

export function registerAnnotationCommand(program: Command) {
  const command = program.command("annotation").description("Manage replay timeline annotations");
  const fail = (error: unknown) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; };
  command.command("add <file> <time> <label...>").action(async (file: string, time: string, label: string[]) => {
    try { console.log(JSON.stringify(await addAnnotation(file, time, label.join(" ")))); } catch (error) { fail(error); }
  });
  command.command("list <file>").option("--json").action(async (file: string, options: { json?: boolean }) => {
    try {
      const entries = await readAnnotations(file);
      if (options.json) console.log(JSON.stringify(entries, null, 2));
      else for (const item of entries) console.log(item.time + " " + item.id + " " + item.label);
    } catch (error) { fail(error); }
  });
  command.command("remove <file> <id>").action(async (file: string, id: string) => {
    try { await removeAnnotation(file, id); } catch (error) { fail(error); }
  });
}
