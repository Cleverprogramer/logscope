import type { LogEntry } from "../types.js";
import type { StatsReport } from "./stats.js";
import { renderHtmlReport } from "./report.js";
import { bucketCounts } from "../dashboard/series.js";
import { displayReportTime } from "../time-display.js";

export interface ReportComparison {
  title: string;
  baseline: { lines: number; errors: number; errorRate: number | null; p95Ms: number | null };
  current: { lines: number; errors: number; errorRate: number | null; p95Ms: number | null };
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A standalone report with activity bars and a bounded sample of entries. */
export function renderReportBundle(title: string, report: StatsReport, entries: LogEntry[], comparison?: ReportComparison): string {
  const times = entries.flatMap(e => e.timestamp ? [e.timestamp.getTime()] : []);
  const first = times.length ? times.reduce((a, b) => Math.min(a, b)) : 0;
  const last = times.length ? times.reduce((a, b) => Math.max(a, b)) : 0;
  const buckets = bucketCounts(times, first, last, 40);
  const max = Math.max(1, ...buckets);
  const bars = buckets.map((n, i) => `<rect x="${i * 10}" y="${80 - n / max * 80}" width="8" height="${n / max * 80}" fill="#2471a3"><title>${n} entries</title></rect>`).join("");
  // Untimed entries precede timed entries; equal timestamps retain input order.
  const recent = [...entries].sort((a, b) =>
    (a.timestamp?.getTime() ?? -Infinity) - (b.timestamp?.getTime() ?? -Infinity) || 0
  ).slice(-100);
  const rows = recent.map(e => `<tr><td>${escape(displayReportTime(e.timestamp?.toISOString()))}</td><td>${e.level}</td><td>${escape(e.source ?? "")}</td><td>${escape(e.message)}</td></tr>`).join("");
  const compareSection = comparison ? `<h2>Comparison with ${escape(comparison.title)}</h2><table><tr><th>Metric</th><th>Baseline</th><th>Current</th></tr><tr><td>Lines</td><td>${comparison.baseline.lines}</td><td>${comparison.current.lines}</td></tr><tr><td>Errors</td><td>${comparison.baseline.errors}</td><td>${comparison.current.errors}</td></tr><tr><td>Error rate</td><td>${fmtPercent(comparison.baseline.errorRate)}</td><td>${fmtPercent(comparison.current.errorRate)}</td></tr><tr><td>p95 latency</td><td>${comparison.baseline.p95Ms ?? "n/a"} ms</td><td>${comparison.current.p95Ms ?? "n/a"} ms</td></tr></table>` : "";
  const section = `${compareSection}<h2>Activity chart</h2><svg viewBox="0 0 400 80" width="100%" role="img" aria-label="Log volume over time">${bars}</svg><h2>Recent entries (up to 100)</h2><table><tr><th>Time</th><th>Level</th><th>Source</th><th>Message</th></tr>${rows}</table>`;
  return renderHtmlReport(title, report).replace("</body>", section + "</body>");
}

function fmtPercent(value: number | null) { return value === null ? "n/a" : `${(value * 100).toFixed(2)}%`; }
