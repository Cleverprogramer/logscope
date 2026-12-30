import { expect, test } from "bun:test";
import { detectServiceSpikes, streamDetectServiceSpikes } from "../src/analysis/service-anomalies.js";
import type { LogEntry } from "../src/types.js";

test("service spike detection keeps independent service buckets", () => {
  const entries: LogEntry[] = [];
  const add = (service: string, count: number, minute: number) => {
    for (let i = 0; i < count; i++) entries.push({ line: entries.length, raw: "", message: "", level: "ERROR",
      timestamp: new Date(`2025-01-01T00:${String(minute).padStart(2, "0")}:00Z`), metadata: { service }, unparsed: false });
  };
  add("api", 1, 0); add("api", 1, 1); add("api", 1, 2); add("api", 10, 3);
  add("worker", 1, 0); add("worker", 1, 1); add("worker", 1, 2); add("worker", 1, 3);
  const rows = detectServiceSpikes(entries, 60_000, 2);
  expect(rows.map(row => row.service)).toEqual(["api"]);
  expect(rows[0]?.spikes[0]?.count).toBe(10);
});

test("streaming service spikes detects bursts with a bounded bucket map", async () => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "logscope-service-spikes-"));
  const file = join(dir, "events.log");
  try {
    const lines = [0, 1, 2, ...Array(10).fill(3), 4].map(minute =>
      JSON.stringify({ timestamp: `2025-01-01T00:${String(minute).padStart(2, "0")}:00Z`, level: "error", service: "api", msg: "failed" })).join("\n");
    await writeFile(file, lines);
    const rows = await streamDetectServiceSpikes([file], 60_000, 2, undefined, "ERROR", 20);
    expect(rows.map(row => row.service)).toEqual(["api"]);
    expect(rows[0]?.spikes[0]?.count).toBe(10);
    await expect(streamDetectServiceSpikes([file], 60_000, 2, undefined, "ERROR", 4)).rejects.toThrow("bucket limit");
  } finally { await rm(dir, { recursive: true, force: true }); }
});
