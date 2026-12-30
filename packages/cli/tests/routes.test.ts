import { expect, test } from "bun:test";
import { normalizeRoute, routeSummaries } from "../src/analysis/routes.js";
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
