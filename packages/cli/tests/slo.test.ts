import { expect, test } from "bun:test";
import { calculateSloBurn } from "../src/analysis/slo.js";
import type { LogEntry } from "../src/types.js";

const entry = (minute: number, level: LogEntry["level"]): LogEntry => ({ line: minute, raw: "", message: "", level,
  timestamp: new Date(`2025-01-01T00:${String(minute).padStart(2, "0")}:00Z`), unparsed: false });

test("burn rates use the log's latest timestamp and error budget", () => {
  const [window] = calculateSloBurn([entry(0, "INFO"), entry(1, "ERROR"), entry(2, "INFO")], 99, [180_000]);
  expect(window).toMatchObject({ total: 3, bad: 1, observedErrorRate: 1 / 3, allowedErrorRate: 0.01, status: "page" });
  expect(window?.burnRate).toBeCloseTo(33.333);
});

test("SLO target and windows are validated", () => {
  expect(() => calculateSloBurn([], 99, [1000])).toThrow("timestamped");
  expect(() => calculateSloBurn([entry(0, "INFO")], 100, [1000])).toThrow("target");
  expect(() => calculateSloBurn([entry(0, "INFO")], 99, [])).toThrow("windows");
});
