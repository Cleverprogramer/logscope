import { expect, test } from "bun:test";
import { diagnoseEntries } from "../src/analysis/diagnostics.js";
import type { LogEntry } from "../src/types.js";

test("diagnostics identify formats and keep bounded unparsed samples", () => {
  const entries: LogEntry[] = [
    { line: 0, source: "json.log", raw: '{"level":"INFO","message":"ok"}', message: "ok", level: "INFO", timestamp: null, unparsed: false },
    { line: 1, source: "json.log", raw: "garbage", message: "garbage", level: "UNKNOWN", timestamp: null, unparsed: true },
    { line: 0, source: "app.log", raw: "2026-01-01T00:00:00Z INFO ok", message: "ok", level: "INFO", timestamp: new Date(), unparsed: false },
  ];
  const target = diagnoseEntries(entries, 1);
  expect(target.map(f => [f.source, f.format, f.unparsed, f.samples.length])).toEqual([
    ["json.log", "plain", 1, 1], ["app.log", "plain", 0, 0],
  ]);
});
