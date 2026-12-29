import { expect, test } from "bun:test";
import { buildTraces } from "../src/analysis/trace.js";
import { renderWaterfall } from "../src/analysis/waterfall.js";
import type { LogEntry } from "../src/types.js";
test("waterfall places first and last events at opposite ends", () => {
  const entries: LogEntry[] = [0, 100].map((t, line) => ({
    line, raw: "requestId=abc", message: "requestId=abc", level: "INFO", unparsed: false, timestamp: new Date(t),
  }));
  const lines = renderWaterfall(buildTraces(entries)[0]!, 4);
  expect(lines[0]).toContain("●   ");
  expect(lines[1]).toContain("───●");
  expect(lines[1]).toContain("+100ms");
});
