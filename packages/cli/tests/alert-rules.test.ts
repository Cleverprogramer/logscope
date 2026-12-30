import { expect, test } from "bun:test";
import { AlertNotificationGate, evaluateAlertRules, LiveAlertRuleEvaluator, streamEvaluateAlertRules, unsilencedAlerts, validateAlertRules } from "../src/analysis/alert-rules.js";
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

test("streaming alert evaluation matches batch rule results", async () => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "logscope-alert-stream-"));
  const file = join(dir, "events.log");
  try {
    const data = "2025-01-01T00:00:00Z INFO ok 10ms\n2025-01-01T00:01:00Z ERROR bad 100ms\n";
    await writeFile(file, data);
    const rules = validateAlertRules([{ name: "errors", metric: "errors", threshold: 1, window: "5m" },
      { name: "latency", metric: "p95Ms", threshold: 50, window: "5m" }]);
    const streamed = await streamEvaluateAlertRules([file], rules);
    const batch = evaluateAlertRules([
      { line: 0, raw: "", message: "ok 10ms", level: "INFO", timestamp: new Date("2025-01-01T00:00:00Z"), unparsed: false },
      { line: 1, raw: "", message: "bad 100ms", level: "ERROR", timestamp: new Date("2025-01-01T00:01:00Z"), unparsed: false },
    ], rules);
    expect(streamed.map(row => [row.name, row.triggered, row.samples])).toEqual(batch.map(row => [row.name, row.triggered, row.samples]));
    expect(streamed[1]?.value).toBeGreaterThanOrEqual(100);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("live rule evaluator updates rolling values and expires stale events", () => {
  const evaluator = new LiveAlertRuleEvaluator(validateAlertRules([
    { name: "errors", metric: "errors", threshold: 2, window: "1m" },
    { name: "latency", metric: "p95Ms", threshold: 100, window: "1m" },
  ]));
  const event = (time: number, level: LogEntry["level"], message: string): LogEntry => ({ line: 0, raw: message,
    message, level, timestamp: new Date(time), unparsed: false });
  expect(evaluator.push(event(0, "ERROR", "120ms failed"))[0]?.value).toBe(1);
  expect(evaluator.push(event(1_000, "INFO", "20ms ok"))[1]?.triggered).toBe(true);
  const current = evaluator.push(event(70_000, "INFO", "10ms ok"));
  expect(current[0]?.value).toBe(0);
  expect(current[0]?.samples).toBe(1);
  expect(current[1]?.triggered).toBe(false);
  expect(current[1]?.value).toBe(10);
});

test("notification gate silences rules and deduplicates repeated triggers", () => {
  const rules = validateAlertRules([
    { name: "errors", metric: "errors", threshold: 1, window: "1m" },
    { name: "latency", metric: "p95Ms", threshold: 10, window: "1m", cooldown: "2s" },
  ]);
  const gate = new AlertNotificationGate(rules, 1_000, ["latency"]);
  const results = [
    { name: "errors", metric: "errors" as const, value: 1, threshold: 1, triggered: true, samples: 1 },
    { name: "latency", metric: "p95Ms" as const, value: 50, threshold: 10, triggered: true, samples: 1 },
  ];
  expect(gate.filter(results, 100).map(row => row.name)).toEqual(["errors"]);
  expect(gate.filter(results, 500)).toEqual([]);
  expect(gate.filter(results, 1_100).map(row => row.name)).toEqual(["errors"]);
  expect(unsilencedAlerts(results, ["*"])).toEqual([]);
});

test("structured alert predicates agree in batch, stream and live evaluation", async () => {
  const rules = validateAlertRules([{ name: "api-5xx", metric: "errors", threshold: 1, window: "5m",
    where: "service.name = api AND status >= 500" }]);
  const events: LogEntry[] = [
    { ...entry(0, "ERROR", "failed"), metadata: { service: { name: "api" }, status: 503 } },
    { ...entry(1, "ERROR", "failed"), metadata: { service: { name: "worker" }, status: 503 } },
    { ...entry(2, "INFO", "ok"), metadata: { service: { name: "api" }, status: 200 } },
  ];
  const batch = evaluateAlertRules(events, rules)[0]!;
  const live = new LiveAlertRuleEvaluator(rules);
  let last = live.results();
  for (const event of events) last = live.push(event);
  expect(batch).toMatchObject({ triggered: true, samples: 1, value: 1 });
  expect(last[0]).toMatchObject({ triggered: batch.triggered, samples: batch.samples, value: batch.value });

  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "logscope-alert-where-"));
  const file = join(dir, "events.jsonl");
  try {
    await writeFile(file, events.map(event => JSON.stringify({ timestamp: event.timestamp?.toISOString(), level: event.level,
      message: event.message, service: event.metadata?.service, status: event.metadata?.status })).join("\n"));
    const streamed = (await streamEvaluateAlertRules([file], rules))[0]!;
    expect(streamed).toMatchObject({ triggered: batch.triggered, samples: batch.samples, value: batch.value });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("alert rules reject malformed structured predicates", () => {
  expect(() => validateAlertRules([{ name: "bad", metric: "errors", threshold: 1, window: "1m", where: "level =" }]))
    .toThrow("expected value");
});
