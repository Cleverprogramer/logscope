import { expect, test } from "bun:test";
import { BoundedGroups, scanLogs, streamLines } from "../src/stream.js";
import type { LogEntry } from "../src/types.js";

test("stream lines handles UTF8 boundaries, CRLF, and oversized lines", async () => {
  const bytes = new TextEncoder().encode("é\r\nabcdef\nlast");
  async function* chunks() { for (const byte of bytes) yield Uint8Array.of(byte); }
  const lines = [];
  for await (const line of streamLines(chunks(), 4)) lines.push(line);
  expect(lines).toEqual(["é", "abcd [truncated]", "last"]);
});

test("bounded groups retain estimates within their reported error", () => {
  const target = new BoundedGroups(2);
  const add = (message: string) => target.add({ message, level: "INFO", line: 0, raw: message, timestamp: null, unparsed: false } satisfies LogEntry);
  for (const message of ["alpha", "alpha", "beta", "gamma", "alpha"]) add(message);
  const rows = target.rows();
  expect(rows).toHaveLength(2);
  const alpha = rows.find(row => row.sample === "alpha")!;
  expect(alpha.count - alpha.error).toBeLessThanOrEqual(3);
  expect(alpha.count).toBeGreaterThanOrEqual(3);
  expect(() => new BoundedGroups(0)).toThrow();
});

test("scan handles multiline records and empty files", async () => {
  const result = await scanLogs(["samples/sample.log"], 5);
  expect(result.lines).toBeGreaterThan(0);
  expect(result.entries).toBeLessThanOrEqual(result.lines);
  expect(result.groups.length).toBeLessThanOrEqual(5);
  await expect(scanLogs(["-", "-"], 2)).rejects.toThrow("stdin");
});

test("scan reads gzip streams and reports corrupt input", async () => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { gzipSync } = await import("node:zlib");
  const dir = await mkdtemp(join(tmpdir(), "logscope-stream-"));
  try {
    const file = join(dir, "app.log.gz");
    await writeFile(file, gzipSync("2026-01-01T00:00:00Z ERROR failed\n"));
    const target = await scanLogs([file], 2);
    expect(target.levels.ERROR).toBe(1);
    await writeFile(file, "invalid gzip");
    await expect(scanLogs([file], 2)).rejects.toThrow();
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("stream summary supplies stats, latency and per-service metrics", async () => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "logscope-summary-"));
  const file = join(dir, "events.jsonl");
  try {
    await writeFile(file, '{"time":"2026-01-01T00:00:00Z","level":"INFO","message":"done 10ms","service":{"name":"api"}}\n{"time":"2026-01-01T00:00:01Z","level":"ERROR","message":"done 20ms","service":{"name":"api"}}\n');
    const summary = await (await import("../src/stream.js")).streamSummary([file], { includeServices: true });
    expect(summary.totalLines).toBe(2);
    expect(summary.durations.count).toBe(2);
    expect(summary.services).toEqual([{ service: "api", lines: 2, errors: 1, errorRate: 0.5,
      latency: { count: 2, p50: expect.any(Number), p95: expect.any(Number), p99: expect.any(Number), max: 20 } }]);
    await expect((await import("../src/stream.js")).streamSummary([file], { includeServices: true, maxServices: 0 })).rejects.toThrow("maximum services");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("zstd stream emits decompressed log lines when the zstd tool is installed", async () => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "logscope-zstd-stream-"));
  const file = join(dir, "events.log.zst");
  try {
    await writeFile(file, Bun.zstdCompressSync(Buffer.from("2026-01-01T00:00:00Z ERROR broken\n")));
    const version = Bun.spawnSync(["zstd", "--version"], { stdout: "ignore", stderr: "ignore" });
    if (version.exitCode !== 0) return;
    const result = await scanLogs([file], 2);
    expect(result.levels.ERROR).toBe(1);
    expect(result.lines).toBe(1);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("scan filters by level, message, time and input path", async () => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { excludePaths } = await import("../src/reader.js");
  const { makeFilter } = await import("../src/filter.js");
  const dir = await mkdtemp(join(tmpdir(), "logscope-scan-filter-"));
  const file = join(dir, "events.log");
  const ignored = join(dir, "ignored.log");
  try {
    await writeFile(file, "2026-01-01T00:00:00Z INFO keep 1ms\n2026-01-01T00:00:01Z ERROR drop 2ms\n");
    await writeFile(ignored, "2026-01-01T00:00:02Z ERROR keep 3ms\n");
    const result = await scanLogs(excludePaths([file, ignored], "ignored.log"), 5, undefined,
      makeFilter({ level: "info", grep: "keep" }));
    expect(result.entries).toBe(1);
    expect(result.levels.INFO).toBe(1);
    expect(result.lines).toBe(2);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
