import type { Command } from "commander";
import { saveWorkspace, loadWorkspace } from "../workspace.js";
import { dashboardCommand, type DashboardOptions } from "./dashboard.js";

export function registerWorkspaceCommand(program: Command) {
  const cmd = program.command("workspace").description("Save and open dashboard workspaces");
  cmd.command("save <path> <files...>").option("--level <levels>").option("--grep <pattern>")
    .option("--since <when>").option("--theme <name>").option("--icons").option("--banner")
    .action(async (path: string, files: string[], options: DashboardOptions) => {
      try { await saveWorkspace(path, files, options); console.log(`saved ${path}`); }
      catch (e) { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }
    });
  cmd.command("open <path>").action(async (path: string) => {
    try { const ws = await loadWorkspace(path); await dashboardCommand(ws.files, ws.options); }
    catch (e) { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }
  });
}
