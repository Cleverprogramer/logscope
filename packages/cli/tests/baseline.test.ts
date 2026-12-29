import { expect, test } from "bun:test";
import { compareBaseline } from "../src/analysis/baseline.js";
import type { LogEntry } from "../src/types.js";
test("compares adjacent windows anchored to the last timestamp", () => {
  const make = (t: number, level: LogEntry["level"]): LogEntry => ({ line: t, raw: "", message: "done", timestamp: new Date(t), level, unparsed: false });
  const result = compareBaseline([make(1000, "INFO"), make(2000, "ERROR")], 1000)!;
  expect(result.baseline.lines).toBe(1);
  expect(result.current.errorRate).toBe(1);
  expect(compareBaseline([], 1000)).toBeNull();
  expect(() => compareBaseline([], 0)).toThrow();
});
