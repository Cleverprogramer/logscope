import { expect, test } from "bun:test";
import { evaluateAlertRules, validateAlertRules } from "../src/analysis/alert-rules.js";
import type { LogEntry } from "../src/types.js";

const entry = (minute: number, level: LogEntry["level"], message: string): LogEntry => ({ line: minute, raw: message, message,
  level, timestamp: new Date(`2025-01-01T00:${String(minute).padStart(2, "0")}:00Z`), unparsed: false });

test("alert rules check recent errors and latency thresholds", () => {
  const rules = validateAlertRules([{ name: "errors", metric: "errors", threshold: 1, window: "5m" },
    { name: "latency", metric: "p95Ms", threshold: 50, window: "5m" }]);
  expect(evaluateAlertRules([entry(0, "INFO", "done 10ms"), entry(1, "ERROR", "slow 100ms")], rules).map(row => row.triggered)).toEqual([true, true]);
});

test("alert rules reject malformed configuration", () => {
  expect(() => validateAlertRules([])).toThrow("non-empty");
  expect(() => validateAlertRules([{ name: "bad", metric: "unknown", threshold: 1, window: "5m" }])).toThrow("invalid metric");
});
