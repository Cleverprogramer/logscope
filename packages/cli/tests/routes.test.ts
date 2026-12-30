import { expect, test } from "bun:test";
import { normalizeRoute, routeBreakdowns, routeSummaries, streamRouteBreakdowns } from "../src/analysis/routes.js";
import { streamRouteSummaries } from "../src/analysis/routes.js";
import type { LogEntry } from "../src/types.js";

const entry = (message: string, metadata?: Record<string, unknown>, level: LogEntry["level"] = "INFO"): LogEntry =>
  ({ line: 0, raw: message, message, metadata, timestamp: null, level, unparsed: false });

test("route names normalize IDs and query strings", () => {
  expect(normalizeRoute("/users/123/orders/abc?include=all")).toBe("/users/:id/orders/abc");
});

test("route summaries infer request paths and aggregate performance", () => {
  const rows = routeSummaries([entry("GET /users/123 20ms"), entry("GET /users/999 40ms", undefined, "ERROR"),
    entry("finished", { http: { route: "/health" }, duration_ms: 2 })]);
  expect(rows[0]).toMatchObject({ route: "/users/:id", lines: 2, errors: 1, errorRate: 0.5 });
  expect(rows[1]?.route).toBe("/health");
});

test("streaming route summaries match batch aggregates and enforce a route cap", async () => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "logscope-route-stream-"));
  const file = join(dir, "events.jsonl");
  try {
    await writeFile(file, '{"level":"INFO","message":"GET /users/123 10ms"}\n{"level":"ERROR","message":"GET /users/999 30ms"}\n');
    const rows = await streamRouteSummaries([file]);
    expect(rows[0]).toMatchObject({ route: "/users/:id", lines: 2, errors: 1, errorRate: 0.5 });
    await expect(streamRouteSummaries([file], undefined, 1)).resolves.toHaveLength(1);
    await writeFile(file, '{"level":"INFO","message":"GET /a"}\n{"level":"INFO","message":"GET /b"}\n');
    await expect(streamRouteSummaries([file], undefined, 1)).rejects.toThrow("cardinality");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("route breakdowns split by service and HTTP status in batch and stream modes", async () => {
  const data = [
    { level: "INFO", message: "GET /orders/1 10ms", service: "api", status_code: 200 },
    { level: "ERROR", message: "GET /orders/2 20ms", service: "api", status_code: 500 },
    { level: "INFO", message: "GET /orders/1 30ms", service: "worker", status_code: 200 },
  ].map(row => JSON.stringify(row)).join("\n");
  const entries = data.split("\n").map((line, index) => {
    const row = JSON.parse(line) as { level: string; message: string; service: string; status_code: number };
    return { line: index, raw: line, message: row.message, level: row.level as LogEntry["level"], timestamp: null,
      metadata: { service: row.service, status_code: row.status_code }, unparsed: false };
  });
  const batch = routeBreakdowns(entries, { byService: true, byStatus: true });
  expect(batch).toHaveLength(3);
  expect(batch.find(row => row.service === "api" && row.status === "500")).toMatchObject({ route: "/orders/:id", lines: 1, errors: 1 });

  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "logscope-route-breakdown-"));
  const file = join(dir, "events.jsonl");
  try {
    await writeFile(file, data);
    const streamed = await streamRouteBreakdowns([file], { byService: true, byStatus: true });
    expect(streamed.map(row => [row.service, row.route, row.status, row.lines, row.errors]))
      .toEqual(batch.map(row => [row.service, row.route, row.status, row.lines, row.errors]));
    await expect(streamRouteBreakdowns([file], { byService: true, byStatus: true }, 2)).rejects.toThrow("cardinality");
  } finally { await rm(dir, { recursive: true, force: true }); }
});
