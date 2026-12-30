import { expect, test } from "bun:test";
import { normalizeRoute, routeSummaries } from "../src/analysis/routes.js";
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
