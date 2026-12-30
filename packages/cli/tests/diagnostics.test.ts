import { expect, test } from "bun:test";
import { diagnoseEntries, streamDiagnose } from "../src/analysis/diagnostics.js";
import type { LogEntry } from "../src/types.js";

test("diagnostics identify formats and keep bounded unparsed samples", () => {
  const entries: LogEntry[] = [
    { line: 0, source: "json.log", raw: '{"level":"INFO","message":"ok"}', message: "ok", level: "INFO", timestamp: null, unparsed: false },
    { line: 1, source: "json.log", raw: "garbage", message: "garbage", level: "UNKNOWN", timestamp: null, unparsed: true },
    { line: 0, source: "app.log", raw: "2026-01-01T00:00:00Z INFO ok", message: "ok", level: "INFO", timestamp: new Date(), unparsed: false },
  ];
  const target = diagnoseEntries(entries, 1);
  expect(target.map(f => [f.source, f.format, f.unparsed, f.samples.length])).toEqual([
    ["json.log", "json", 1, 1], ["app.log", "plain", 0, 0],
  ]);
});

test("stream diagnostics match batch counts and cap source samples", async () => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "logscope-doctor-stream-"));
  const json = join(dir, "json.log"), plain = join(dir, "plain.log");
  try {
    await writeFile(json, '{"level":"INFO","message":"ok"}\ngarbage\nmore garbage\n');
    await writeFile(plain, "2026-01-01T00:00:00Z INFO ok\n");
    const result = await streamDiagnose([json, plain], 1);
    expect(result.map(row => [row.source.split("/").at(-1), row.format, row.entries, row.unparsed, row.samples.length]))
      .toEqual([["json.log", "plain", 3, 2, 1], ["plain.log", "plain", 1, 0, 0]]);
    await expect(streamDiagnose([json, plain], 1, 1)).rejects.toThrow("source limit");
  } finally { await rm(dir, { recursive: true, force: true }); }
});
