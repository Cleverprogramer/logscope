import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { mergeTimeline } from "../src/merge-stream.js";
import { compareWindows, latencyHistogram, pivotEntries, profileFields, qualityProfile, sampleEntries } from "../src/analysis/exploration.js";
import type { LogEntry } from "../src/types.js";

const cli = fileURLToPath(new URL("../src/index.ts", import.meta.url));
async function fixture(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "logscope-exploration-"));
  try { await run(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}
function invoke(cwd: string, args: string[]) {
  const result = Bun.spawnSync([process.execPath, cli, ...args], { cwd, env: { ...process.env, HOME: cwd, NO_COLOR: "1" } });
  return { code: result.exitCode, out: result.stdout.toString(), err: result.stderr.toString() };
}
async function* source(entries: LogEntry[]) { yield* entries; }
const row = (time: string | null, message: string, level: LogEntry["level"] = "INFO", service = "api"): LogEntry => ({
  line: 0, source: "app", raw: message, message, level, timestamp: time ? new Date(time) : null,
  metadata: { service }, unparsed: false,
});

test("streaming timeline merges sorted sources and rejects disorder", async () => {
  await fixture(async dir => {
    const a = join(dir, "a.log"), b = join(dir, "b.log");
    await writeFile(a, "2026-01-01T00:00:01Z INFO a\n2026-01-01T00:00:03Z INFO c\n");
    await writeFile(b, "2026-01-01T00:00:02Z ERROR b\n2026-01-01T00:00:03Z INFO d\n");
    const merged = [];
    for await (const entry of mergeTimeline([a, b])) merged.push(entry.message);
    expect(merged).toEqual(["a", "b", "c", "d"]);
    const output = invoke(dir, ["timeline", "a.log", "b.log", "--stream", "--out", "jsonl", "--level", "error"]);
    expect(output.code).toBe(0);
    expect(JSON.parse(output.out).message).toBe("b");
    expect(invoke(dir, ["timeline", "a.log", "--stream", "--newest-first"]).code).toBe(1);
    await writeFile(b, "2026-01-01T00:00:04Z INFO late\n2026-01-01T00:00:02Z INFO early\n");
    expect(invoke(dir, ["timeline", "b.log", "--stream"]).err).toContain("timestamp order");
  });
});

test("pivot, quality, field profiling and sampling use bounded streaming state", async () => {
  const entries = [row("2026-01-02Z", "100ms", "ERROR"), row("2026-01-01Z", "5ms", "INFO", "worker"),
    row(null, "5ms", "INFO", "worker")];
  expect(await pivotEntries(source(entries), "level", "service")).toEqual([
    { row: "ERROR", column: "api", count: 1 }, { row: "INFO", column: "worker", count: 2 },
  ]);
  await expect(pivotEntries(source(entries), "level", "service", 1)).rejects.toThrow("limit");
  expect((await qualityProfile(source(entries)))[0]).toMatchObject({ untimed: 1, outOfOrder: 1, consecutiveDuplicates: 1 });
  expect((await profileFields(source(entries), 2, 1))[0]).toMatchObject({ field: "service", present: 3, truncated: true });
  const many = Array.from({ length: 50 }, (_, i) => row(null, String(i)));
  const first = await sampleEntries(source(many), 5, 42);
  expect(first).toHaveLength(5);
  expect(await sampleEntries(source(many), 5, 42)).toEqual(first);
});

test("window comparison uses half-open ranges and histogram includes upper bounds", async () => {
  const entries = [row("2026-01-01Z", "0.5ms", "ERROR"), row("2026-01-02Z", "10ms"), row("2026-01-03Z", "11ms")];
  const times = ["2026-01-01Z", "2026-01-02Z", "2026-01-02Z", "2026-01-03Z"].map(Date.parse) as [number, number, number, number];
  const compared = await compareWindows(source(entries), times);
  expect(compared.before).toMatchObject({ lines: 1, errors: 1 });
  expect(compared.after).toMatchObject({ lines: 1, errors: 0 });
  expect(compared.before.latency.p95).toBeGreaterThan(0.49);
  expect(await latencyHistogram(source(entries), [0.5, 10])).toEqual([
    { upperMs: 0.5, count: 1 }, { upperMs: 10, count: 1 }, { upperMs: null, count: 1 },
  ]);
  await expect(compareWindows(source(entries), [1, 4, 3, 5])).rejects.toThrow("nonoverlapping");
  await expect(latencyHistogram(source(entries), [10, 5])).rejects.toThrow("increasing");
});

test("exploration commands, saved query testing and bookmark exports work through CLI", async () => {
  await fixture(async dir => {
    await writeFile(join(dir, "app.log"), [
      '{"timestamp":"2026-01-01T00:00:00Z","level":"ERROR","message":"failed 5ms","service":"api"}',
      '{"timestamp":"2026-01-02T00:00:00Z","level":"INFO","message":"ok 20ms","service":"worker"}',
    ].join("\n"));
    expect(invoke(dir, ["pivot", "app.log", "--row", "level", "--column", "service"]).code).toBe(0);
    expect(JSON.parse(invoke(dir, ["fields", "app.log"]).out)[0].field).toBe("service");
    expect(JSON.parse(invoke(dir, ["quality", "app.log"]).out)[0].entries).toBe(2);
    expect(invoke(dir, ["sample", "app.log", "--count", "1"]).out.trim().split("\n")).toHaveLength(1);
    expect(JSON.parse(invoke(dir, ["latency", "app.log", "--histogram", "5,10", "--json"]).out)[0].count).toBe(1);
    expect(invoke(dir, ["query", "save", "errors", "level = error"]).code).toBe(0);
    expect(JSON.parse(invoke(dir, ["query", "test", "errors", "app.log"]).out).count).toBe(1);
    const compared = invoke(dir, ["compare-windows", "app.log", "--baseline-start", "2026-01-01", "--baseline-end", "2026-01-02",
      "--current-start", "2026-01-02", "--current-end", "2026-01-03"]);
    expect(compared.code).toBe(0);
    expect(JSON.parse(compared.out).delta.errors).toBe(-1);
    await writeFile(join(dir, "bookmarks.json"), JSON.stringify([{ id: "a", createdAt: "2026-01-01T00:00:00Z",
      entry: row("2026-01-01Z", "failed", "ERROR") }]));
    const exported = invoke(dir, ["bookmark", "export", "--file", "bookmarks.json", "--format", "csv", "--where", "level = error"]);
    expect(exported.code).toBe(0);
    expect(exported.out).toContain("failed");
    expect(invoke(dir, ["snapshot", "open", "missing.json", "--speed", "0"]).code).toBe(1);
  });
});
