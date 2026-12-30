import { expect, test } from "bun:test";
import { buildSpanTraces } from "../src/analysis/spans.js";
import type { LogEntry } from "../src/types.js";

const span = (metadata: Record<string, unknown>, message = "work"): LogEntry => ({ line: 0, raw: message, message,
  level: "INFO", timestamp: new Date("2025-01-01T00:00:00Z"), metadata, unparsed: false });

test("span trees connect parent and child spans and derive elapsed time", () => {
  const traces = buildSpanTraces([
    span({ trace_id: "trace", span_id: "root", name: "request", service: { name: "api" }, start_time: "2025-01-01T00:00:00Z", end_time: "2025-01-01T00:00:01Z" }),
    span({ trace_id: "trace", span_id: "child", parent_span_id: "root", name: "query", duration_ms: 20, "service.name": "db" }),
  ]);
  expect(traces[0]?.spans).toBe(2);
  expect(traces[0]?.roots[0]).toMatchObject({ name: "request", service: "api", durationMs: 1000 });
  expect(traces[0]?.roots[0]?.children[0]).toMatchObject({ name: "query", service: "db", durationMs: 20 });
});

test("trace filter narrows output", () => {
  expect(buildSpanTraces([span({ trace_id: "a", span_id: "1" }), span({ trace_id: "b", span_id: "2" })], "b").map(row => row.traceId)).toEqual(["b"]);
});

test("critical path chooses the longest nested dependency and subtracts child time", () => {
  const traces = buildSpanTraces([
    span({ trace_id: "trace", span_id: "root", name: "request", duration_ms: 100, service: { name: "api" } }),
    span({ trace_id: "trace", span_id: "a", parent_span_id: "root", name: "cache", duration_ms: 30, service: { name: "cache" } }),
    span({ trace_id: "trace", span_id: "b", parent_span_id: "root", name: "database", duration_ms: 60, service: { name: "db" } }),
    span({ trace_id: "trace", span_id: "leaf", parent_span_id: "b", name: "query", duration_ms: 20, service: { name: "db" } }),
  ]);
  expect(traces[0]?.criticalPath).toMatchObject({ durationMs: 70, complete: true,
    spans: [{ spanId: "root", exclusiveMs: 10 }, { spanId: "b", exclusiveMs: 40 }, { spanId: "leaf", exclusiveMs: 20 }] });
});

test("critical path marks missing duration data as incomplete", () => {
  const traces = buildSpanTraces([
    span({ trace_id: "trace", span_id: "root", duration_ms: 100 }),
    span({ trace_id: "trace", span_id: "child", parent_span_id: "root" }),
  ]);
  expect(traces[0]?.criticalPath).toMatchObject({ durationMs: null, complete: false });
});
