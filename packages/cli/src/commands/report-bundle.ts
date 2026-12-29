import type { LogEntry } from "../types.js";
import type { StatsReport } from "./stats.js";
import { renderHtmlReport } from "./report.js";
import { bucketCounts } from "../dashboard/series.js";

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A standalone report with activity bars and a bounded sample of entries. */
export function renderReportBundle(title: string, report: StatsReport, entries: LogEntry[]): string {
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
  const rows = recent.map(e => `<tr><td>${escape(e.timestamp?.toISOString() ?? "?")}</td><td>${e.level}</td><td>${escape(e.source ?? "")}</td><td>${escape(e.message)}</td></tr>`).join("");
  const section = `<h2>Activity chart</h2><svg viewBox="0 0 400 80" width="100%" role="img" aria-label="Log volume over time">${bars}</svg><h2>Recent entries (up to 100)</h2><table><tr><th>Time</th><th>Level</th><th>Source</th><th>Message</th></tr>${rows}</table>`;
  return renderHtmlReport(title, report).replace("</body>", section + "</body>");
}
