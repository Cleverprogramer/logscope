import { expect, test } from "bun:test";
import { compareSchemas, schemaGateViolations, schemaPolicyViolations, summarizeSchema } from "../src/analysis/schema.js";
import type { LogEntry } from "../src/types.js";

const entry = (metadata?: Record<string, unknown>): LogEntry => ({
  line: 0, raw: "", message: "", level: "INFO", timestamp: null, unparsed: false, metadata,
});

test("schema counts nested types, missing values and escaped paths", () => {
  const target = summarizeSchema([entry({ service: { name: "api" }, "a/b": null }), entry({ service: { name: 7 } }), entry()]);
  expect(target.fields.find(f => f.path === "/service/name")).toEqual({
    path: "/service/name", present: 2, missing: 1, types: { string: 1, number: 1 },
  });
  expect(target.fields.find(f => f.path === "/a~1b")?.types).toEqual({ null: 1 });
});

test("schema comparison detects additions, removals and changed types", () => {
  const target = compareSchemas(summarizeSchema([entry({ old: true, x: 1 })]),
    summarizeSchema([entry({ x: "one", fresh: [] })]));
  expect(target.added.map(f => f.path)).toEqual(["/fresh"]);
  expect(target.removed.map(f => f.path)).toEqual(["/old"]);
  expect(target.changed[0]?.typesChanged).toBe(true);
});

test("schema gates can fail on breaking or any changes", () => {
  const changes = compareSchemas(
    summarizeSchema([entry({ kept: 1, removed: true, oldType: 1, steady: "x" })]),
    summarizeSchema([entry({ kept: 1, newField: true, oldType: "x", steady: "x" }), entry({})]),
  );

  expect(schemaGateViolations(changes, ["breaking"])).toEqual([
    "removed field /removed",
    "changed types for /oldType",
  ]);
  expect(schemaGateViolations(changes, ["any"])).toEqual([
    "added field /newField",
    "removed field /removed",
    "changed missing rate for /kept",
    "changed types for /oldType",
    "changed missing rate for /oldType",
    "changed missing rate for /steady",
  ]);
});

test("schema policies require and forbid exact metadata paths", () => {
  const schema = summarizeSchema([entry({ service: { name: "api" }, token: "secret" })]);
  expect(schemaPolicyViolations(schema, {
    required: ["/service/name", "/request/id"],
    forbidden: ["/token", "/password"],
  })).toEqual([
    "missing required field /request/id",
    "present forbidden field /token",
  ]);
});
