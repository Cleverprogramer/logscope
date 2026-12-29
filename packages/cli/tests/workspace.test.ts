import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveWorkspace, loadWorkspace } from "../src/workspace.js";
test("workspace round trip preserves filters and refuses overwrite", async () => {
  const dir = await mkdtemp(join(tmpdir(), "logscope-ws-"));
  try {
    const path = join(dir, "workspace.json");
    await saveWorkspace(path, ["a.log"], { level: "error" });
    expect(await loadWorkspace(path)).toEqual({ version: 1, files: ["a.log"], options: { level: "error" } });
    await expect(saveWorkspace(path, ["b.log"], {})).rejects.toThrow();
  } finally { await rm(dir, { recursive: true, force: true }); }
});
