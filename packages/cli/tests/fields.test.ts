import { expect, test } from "bun:test";
import { fieldValues, matchesField } from "../src/dashboard/fields.js";
import type { LogEntry } from "../src/types.js";
test("nested scalar fields are counted and matched by type", () => {
  const entry: LogEntry = { line: 0, raw: "", message: "", level: "INFO", timestamp: null, unparsed: false, metadata: { service: { port: 80 } } };
  const fields = fieldValues([entry, entry]);
  expect(fields).toEqual([{ field: "service.port", value: "80", count: 2 }]);
  expect(matchesField(entry, fields[0]!)).toBe(true);
  expect(matchesField(entry, { field: "service.port", value: '"80"', count: 1 })).toBe(false);
});
