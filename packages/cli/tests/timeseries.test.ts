import { expect, test } from "bun:test";
import { streamTimeBuckets, timeBuckets } from "../src/analysis/timeseries.js";
import type { LogEntry } from "../src/types.js";

test("time buckets count levels and latency in UTC-aligned intervals", () => {
  const entries: LogEntry[] = [
    { line: 0, raw: "", message: "done 20ms", level: "INFO", timestamp: new Date("2025-01-01T00:00:05Z"), unparsed: false },
    { line: 1, raw: "", message: "failed 100ms", level: "ERROR", timestamp: new Date("2025-01-01T00:00:55Z"), unparsed: false },
    { line: 2, raw: "", message: "warn 10ms", level: "WARN", timestamp: new Date("2025-01-01T00:01:01Z"), unparsed: false },
    { line: 3, raw: "", message: "no time", level: "INFO", timestamp: null, unparsed: false },
  ];
  const rows = timeBuckets(entries, 60_000);
  expect(rows.map(row => [row.lines, row.errors, row.latency.count])).toEqual([[2, 1, 2], [1, 0, 1]]);
  expect(rows[0]).toMatchObject({ start: "2025-01-01T00:00:00.000Z", errorRate: 0.5 });
  expect(rows[0]?.latency.p95).toBeGreaterThanOrEqual(100);
});

test("streaming time buckets match batch values and enforce memory cap", async () => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "logscope-timeseries-"));
  const file = join(dir, "events.jsonl");
  const data = [
    { timestamp: "2025-01-01T00:00:05Z", level: "info", msg: "done 20ms" },
    { timestamp: "2025-01-01T00:00:55Z", level: "error", msg: "failed 100ms" },
    { timestamp: "2025-01-01T00:01:01Z", level: "warn", msg: "warn 10ms" },
  ].map(row => JSON.stringify(row)).join("\n");
  try {
    await writeFile(file, data);
    const rows = await streamTimeBuckets([file], 60_000);
    expect(rows.map(row => [row.lines, row.errors, row.latency.count])).toEqual([[2, 1, 2], [1, 0, 1]]);
    await expect(streamTimeBuckets([file], 60_000, 1)).rejects.toThrow("bucket limit");
  } finally { await rm(dir, { recursive: true, force: true }); }
});
