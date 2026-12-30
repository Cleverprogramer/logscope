import { expect, test } from "bun:test";
import { serviceFlows } from "../src/analysis/flow.js";
import type { LogEntry } from "../src/types.js";

const span = (spanId: string, service: string, parentSpanId?: string, durationMs = 10): LogEntry => ({ line: 0,
  raw: "", message: "", level: "INFO", timestamp: new Date("2025-01-01T00:00:00Z"), unparsed: false,
  metadata: { trace_id: "trace", span_id: spanId, parent_span_id: parentSpanId, service: { name: service }, duration_ms: durationMs } });

test("service flow aggregates cross-service parent-child span edges", () => {
  const edges = serviceFlows([span("root", "web"), span("db1", "database", "root", 10), span("db2", "database", "root", 30), span("cache", "cache", "db1", 5)]);
  expect(edges.map(edge => [edge.from, edge.to, edge.requests])).toEqual([["database", "cache", 1], ["web", "database", 1]]);
  expect(edges.find(edge => edge.from === "web")?.latency.p95).toBe(30);
});
