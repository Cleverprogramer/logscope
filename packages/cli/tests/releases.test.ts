import { expect, test } from "bun:test";
import { compareReleases, releaseSummaries } from "../src/analysis/releases.js";
import type { LogEntry } from "../src/types.js";

const entry = (release: string, time: string, level: LogEntry["level"], latency: number): LogEntry => ({ line: 0,
  raw: "", message: `${latency}ms`, level, timestamp: new Date(time), metadata: { release }, unparsed: false });

test("release summaries order releases by observed time and compare performance", () => {
  const entries = [entry("r1", "2025-01-01T00:00:00Z", "INFO", 10), entry("r2", "2025-01-02T00:00:00Z", "ERROR", 20)];
  expect(releaseSummaries(entries).map(row => row.release)).toEqual(["r1", "r2"]);
  expect(compareReleases(entries).changes).toEqual({ p95Percent: 100, errorRatePoints: 100 });
});

test("release comparison requires two distinct releases", () => {
  expect(() => compareReleases([entry("r1", "2025-01-01T00:00:00Z", "INFO", 1)])).toThrow("two releases");
});
