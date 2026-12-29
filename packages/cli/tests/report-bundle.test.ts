import { expect, test } from "bun:test";
import { renderReportBundle } from "../src/commands/report-bundle.js";
test("bundle includes a chart and escapes log messages", () => {
  const report = { totalLines: 1, unparsedLines: 0, levels: { ERROR: 1, WARN: 0, INFO: 0, DEBUG: 0, UNKNOWN: 0 }, timeRange: { first: null, last: null }, topGroups: [] };
  const html = renderReportBundle("test", report, [{ line: 0, raw: "", message: "<hello>", level: "ERROR", timestamp: null, unparsed: false }]);
  expect(html).toContain("<svg");
  expect(html).toContain("&lt;hello&gt;");
});
