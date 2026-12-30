import { expect, test } from "bun:test";
import { makeExplainFilter } from "../src/commands/explain.js";
import type { LogEntry } from "../src/types.js";

const entry = (level: LogEntry["level"], message: string): LogEntry => ({
  line: 0, raw: message, message, level, timestamp: null, unparsed: false,
});

test("context counts are not treated as time bounds for level and grep filters", () => {
  const error = entry("ERROR", "payment failed");
  const info = entry("INFO", "payment failed");
  expect(makeExplainFilter({ level: "error", before: "10", after: "2" })(error)).toBe(true);
  expect(makeExplainFilter({ grep: "payment", before: "10", after: "2" })(info)).toBe(true);
  expect(makeExplainFilter({ where: "level = INFO", before: "10" })(info)).toBe(true);
});
