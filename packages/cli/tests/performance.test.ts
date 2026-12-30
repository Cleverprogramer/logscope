import { expect, test } from "bun:test";
import { checkBudgets, performanceSummary, serviceSummaries } from "../src/analysis/performance.js";
import type { LogEntry } from "../src/types.js";

const entry = (level: LogEntry["level"], message: string, metadata?: Record<string, unknown>): LogEntry =>
  ({ line: 0, raw: message, message, level, timestamp: null, unparsed: false, metadata });

test("budgets use per entry durations and inclusive limits", () => {
  const target = performanceSummary([entry("INFO", "done 30ms", { duration_ms: 10 }), entry("ERROR", "done 20ms")]);
  expect(target.latency).toEqual({ count: 2, p50: 10, p95: 20, p99: 20, max: 20 });
  expect(checkBudgets(target, { p95Ms: 20, errorPercent: 49 }).map(c => c.status)).toEqual(["pass", "fail"]);
});

test("budgets distinguish missing samples and invalid limits", () => {
  const target = performanceSummary([]);
  expect(checkBudgets(target, { p95Ms: 10, errorPercent: 0 }).map(c => c.status)).toEqual(["insufficient", "insufficient"]);
  expect(() => checkBudgets(target, {})).toThrow();
  expect(() => checkBudgets(target, { errorPercent: 101 })).toThrow();
  expect(() => checkBudgets(target, { p95Ms: 5, minSamples: 0 })).toThrow();
});

test("service summaries support nested and literal fields", () => {
  const target = serviceSummaries([entry("INFO", "5ms", { service: { name: "api" } }),
    entry("ERROR", "10ms", { "service.name": "api" }), entry("INFO", "hello")]);
  expect(target.map(s => [s.service, s.lines, s.errorRate])).toEqual([["api", 2, 0.5], ["unknown", 1, 0]]);
});

test("service mappings combine aliases before calculating summaries", () => {
  const rows = serviceSummaries([entry("INFO", "5ms", { service: "api-v1" }), entry("ERROR", "10ms", { service: "api-v2" })], undefined,
    { "api-v1": "api", "api-v2": "api" });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ service: "api", lines: 2, errors: 1, errorRate: 0.5 });
});
