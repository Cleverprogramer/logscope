import { expect, test } from "bun:test";
import { detectServiceSpikes } from "../src/analysis/service-anomalies.js";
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
