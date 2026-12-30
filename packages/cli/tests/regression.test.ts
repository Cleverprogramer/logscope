import { expect, test } from "bun:test";
import { comparePerformance, regressionExitCode } from "../src/analysis/regression.js";
import type { LogEntry } from "../src/types.js";

const entry = (duration: number, level: LogEntry["level"] = "INFO"): LogEntry => ({
  line: 0, raw: "", message: duration + "ms", level, timestamp: null, unparsed: false,
});

test("regression compares relative latency and error rate points", () => {
  const target = comparePerformance([entry(100), entry(100)], [entry(130), entry(130, "ERROR")],
    { p95Increase: 20, errorIncrease: 10 });
  expect(target.checks.map(c => [c.increase, c.status])).toEqual([[30, "regression"], [50, "regression"]]);
  expect(regressionExitCode(target.checks)).toBe(1);
});

test("regression handles missing samples and zero baseline", () => {
  const target = comparePerformance([entry(0)], [entry(5)], { p95Increase: 20 });
  expect(target.checks[0]?.status).toBe("regression");
  expect(regressionExitCode(comparePerformance([], [entry(1)], { errorIncrease: 1 }).checks)).toBe(2);
  expect(() => comparePerformance([], [], {})).toThrow();
});
