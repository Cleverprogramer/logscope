import type { Command } from "commander";
import { resolvePanels } from "../dashboard/layout.js";
import { saveWorkspace, loadWorkspace } from "../workspace.js";
import { dashboardCommand, type DashboardOptions } from "./dashboard.js";

export function registerWorkspaceCommand(program: Command) {
  const cmd = program.command("workspace").description("Save and open dashboard workspaces");
  cmd.command("save <path> <files...>").option("--level <levels>").option("--grep <pattern>")
    .option("--where <query>").option("--query <name>").option("--queries-file <path>")
    .option("--bookmarks-file <path>")
    .option("--since <when>").option("--panels <names>").option("--theme <name>").option("--icons").option("--banner").option("--replay").option("--speed <n>").option("--annotations <file>")
    .action(async (path: string, files: string[], options: DashboardOptions) => {
      try { if (options.panels !== undefined) resolvePanels(options.panels.split(",").map(p => p.trim()).filter(Boolean)); await saveWorkspace(path, files, options); console.log(`saved ${path}`); }
      catch (e) { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }
    });
  cmd.command("open <path>").action(async (path: string) => {
    try { const ws = await loadWorkspace(path); await dashboardCommand(ws.files, ws.options); }
    catch (e) { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }
  });
}
