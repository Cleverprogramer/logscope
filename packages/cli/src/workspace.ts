import { readFile, writeFile } from "node:fs/promises";
import type { DashboardOptions } from "./commands/dashboard.js";

export interface Workspace { version: 1; files: string[]; options: DashboardOptions }
export async function saveWorkspace(path: string, files: string[], options: DashboardOptions) {
  if (!files.length) throw new Error("workspace requires at least one file");
  await writeFile(path, JSON.stringify({ version: 1, files, options } satisfies Workspace, null, 2) + "\n", { flag: "wx" });
}
export async function loadWorkspace(path: string): Promise<Workspace> {
  const value = JSON.parse(await readFile(path, "utf8")) as Partial<Workspace>;
  if (value.version !== 1 || !Array.isArray(value.files) || !value.files.length ||
      !value.files.every(f => typeof f === "string" && f.length > 0) ||
      !value.options || typeof value.options !== "object" || Array.isArray(value.options))
    throw new Error("invalid workspace file");
  return value as Workspace;
}
