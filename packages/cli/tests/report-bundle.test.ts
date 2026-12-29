import { expect, test } from "bun:test";
import { renderReportBundle } from "../src/commands/report-bundle.js";
test("bundle includes a chart and escapes log messages", () => {
  const report = { totalLines: 1, unparsedLines: 0, levels: { ERROR: 1, WARN: 0, INFO: 0, DEBUG: 0, UNKNOWN: 0 }, timeRange: { first: null, last: null }, topGroups: [] };
  const html = renderReportBundle("test", report, [{ line: 0, raw: "", message: "<hello>", level: "ERROR", timestamp: null, unparsed: false }]);
  expect(html).toContain("<svg");
  expect(html).toContain("&lt;hello&gt;");
});

test("bundle selects the latest entries in chronological order across sources", () => {
  const report = { totalLines: 101, unparsedLines: 0, levels: { ERROR: 0, WARN: 0, INFO: 101, DEBUG: 0, UNKNOWN: 0 }, timeRange: { first: null, last: null }, topGroups: [] };
  const entries = Array.from({ length: 101 }, (_, i) => ({
    line: i, raw: "", message: `event-${i}`, level: "INFO" as const,
    timestamp: new Date(i * 1000), unparsed: false,
  })).reverse();
  const html = renderReportBundle("test", report, entries);
  expect(html).not.toContain(">event-0<");
  expect(html.indexOf(">event-1<")).toBeLessThan(html.indexOf(">event-100<"));
});

test("bundle reads stdin once and rejects Markdown output", async () => {
  const run = (args: string[]) => Bun.spawnSync({
    cmd: ["bun", "run", "packages/cli/src/index.ts", "report", "-", ...args],
    stdin: new TextEncoder().encode("2026-01-01T00:00:00Z ERROR unique-bundle-entry\n"),
    stdout: "pipe", stderr: "pipe",
  });
  const result = run(["--bundle"]);
  expect(result.exitCode).toBe(0);
  expect(result.stdout.toString()).toContain(">unique-bundle-entry<");
  expect(result.stdout.toString()).toContain("<div class=\"n\">1</div>lines");
  const conflict = run(["--bundle", "--md"]);
  expect(conflict.exitCode).toBe(1);
  expect(conflict.stderr.toString()).toContain("--bundle requires HTML output");
});
