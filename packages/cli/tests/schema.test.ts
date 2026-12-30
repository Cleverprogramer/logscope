import { expect, test } from "bun:test";
import { compareSchemas, summarizeSchema } from "../src/analysis/schema.js";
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
