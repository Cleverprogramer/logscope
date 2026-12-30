import { expect, test } from "bun:test";
import { compareSeasonalBaseline } from "../src/analysis/baseline.js";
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
