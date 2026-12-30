import { expect, test } from "bun:test";
import { compareSeasonalBaseline, streamCompareBaseline, streamCompareSeasonalBaseline } from "../src/analysis/baseline.js";
import type { LogEntry } from "../src/types.js";

const at = (time: string, level: LogEntry["level"]): LogEntry => ({ line: 0, raw: "", message: "", level,
  timestamp: new Date(time), unparsed: false });

test("seasonal baseline matches the same time window on prior days", () => {
  const latest = Date.parse("2025-01-08T12:00:00Z");
  const rows = [at("2025-01-07T11:30:00Z", "INFO"), at("2025-01-07T11:45:00Z", "ERROR"),
    at("2025-01-08T11:40:00Z", "INFO"), at("2025-01-08T11:55:00Z", "ERROR")];
  const result = compareSeasonalBaseline(rows, latest - Date.parse("2025-01-08T11:00:00Z"), 2);
  expect(result?.reference.populatedPeriods).toBe(1);
  expect(result?.reference.averageLines).toBe(1);
  expect(result?.current.lines).toBe(2);
});

test("seasonal baseline validates lookback", () => {
  expect(() => compareSeasonalBaseline([], 1000, 0)).toThrow("between 1 and 90");
});

test("streaming adjacent and seasonal baselines preserve bounded summaries", async () => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "logscope-baseline-stream-"));
  const file = join(dir, "events.log");
  try {
    await writeFile(file, "2025-01-06T11:30:00Z INFO old 10ms\n2025-01-07T11:45:00Z ERROR old 20ms\n2025-01-08T11:40:00Z INFO new 30ms\n2025-01-08T11:55:00Z ERROR new 40ms\n");
    const adjacent = await streamCompareBaseline([file], 86_400_000);
    expect(adjacent).toMatchObject({ baseline: { lines: 1 }, current: { lines: 2 }, groupsApproximate: true });
    const seasonal = await streamCompareSeasonalBaseline([file], 3_600_000, 2);
    expect(seasonal).toMatchObject({ current: { lines: 2 }, reference: { populatedPeriods: 2, averageLines: 1 } });
  } finally { await rm(dir, { recursive: true, force: true }); }
});
