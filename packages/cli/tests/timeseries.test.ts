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

test("dimensioned time buckets match batch and streaming service, route and status groups", async () => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "logscope-dimensioned-timeseries-"));
  const file = join(dir, "events.jsonl");
  const rows = [
    { timestamp: "2025-01-01T00:00:05Z", level: "info", message: "GET /users/1 10ms", service: "api", status_code: 200 },
    { timestamp: "2025-01-01T00:00:10Z", level: "error", message: "GET /users/2 20ms", service: "worker", status_code: 500 },
    { timestamp: "2025-01-01T00:00:20Z", level: "warn", message: "GET /health 5ms", service: "api", status_code: 503 },
  ];
  const data = rows.map(row => JSON.stringify(row)).join("\n");
  const batchEntries = rows.map((row, line) => ({ line, raw: JSON.stringify(row), message: row.message,
    level: row.level.toUpperCase() as LogEntry["level"], timestamp: new Date(row.timestamp),
    metadata: { service: row.service, status_code: row.status_code }, unparsed: false }));
  try {
    await writeFile(file, data);
    for (const by of ["service", "route", "status"] as const) {
      const batch = timeBuckets(batchEntries, 60_000, 10, { by });
      const streamed = await streamTimeBuckets([file], 60_000, 10, undefined, { by });
      expect(streamed.map(row => [row.dimension, row.lines, row.errors]))
        .toEqual(batch.map(row => [row.dimension, row.lines, row.errors]));
    }
    await expect(streamTimeBuckets([file], 60_000, 1, undefined, { by: "service" })).rejects.toThrow("bucket limit");
  } finally { await rm(dir, { recursive: true, force: true }); }
});
