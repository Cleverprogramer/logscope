import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getPreset, readPresets, removePreset, savePreset } from "../src/presets.js";

test("presets persist and require explicit replacement", async () => {
  const dir = await mkdtemp(join(tmpdir(), "logscope-presets-"));
  const file = join(dir, "presets.json");
  try {
    await savePreset(file, "app", "{level}: {message}");
    expect(await getPreset(file, "app")).toBe("{level}: {message}");
    await expect(savePreset(file, "app", "{message}")).rejects.toThrow("already exists");
    await savePreset(file, "app", "[{level}] {message}", true);
    expect(await readPresets(file)).toEqual({ app: "[{level}] {message}" });
    await removePreset(file, "app");
    await expect(getPreset(file, "app")).rejects.toThrow("unknown");
    await expect(savePreset(file, "bad", "{level}")).rejects.toThrow();
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("global preset applies to read and scan from stdin", async () => {
  const dir = await mkdtemp(join(tmpdir(), "logscope-preset-cli-"));
  const file = join(dir, "presets.json");
  try {
    await savePreset(file, "app", "[{level}] {message}");
    for (const args of [["read", "-", "--out", "jsonl"], ["scan", "-", "--json"]]) {
      const result = Bun.spawnSync({ cmd: ["bun", "run", "packages/cli/src/index.ts", "--presets-file", file, "--preset", "app", ...args],
        stdin: new TextEncoder().encode("[INFO] hello\n"), stdout: "pipe", stderr: "pipe" });
      expect(result.exitCode).toBe(0);
      expect(result.stdout.toString()).toContain("hello");
      expect(result.stdout.toString()).toContain("INFO");
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("built-in parser packs parse common timestamped layouts", async () => {
  const { getPreset, BUILTIN_PRESETS } = await import("../src/presets.js");
  const { compileFormat } = await import("../src/parser/custom.js");
  expect(Object.keys(BUILTIN_PRESETS)).toEqual(["iso-level", "bracket-level", "logfmt"]);
  const format = await getPreset("/tmp/nonexistent-logscope-presets.json", "bracket-level");
  expect(compileFormat(format)("[2026-01-01T00:00:00Z] [ERROR] failed")?.level).toBe("ERROR");
  await expect(getPreset("/tmp/nonexistent-logscope-presets.json", "__proto__")).rejects.toThrow();
});
