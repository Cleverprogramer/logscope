import type { LogEntry } from "../types.js";
import { fieldAt } from "./fields.js";
import { performanceSummary } from "./performance.js";

export function releaseSummaries(entries: LogEntry[], field = "release") {
  const grouped = new Map<string, LogEntry[]>();
  for (const entry of entries) {
    const value = fieldAt(entry.metadata, field) ?? fieldAt(entry.metadata, "deployment.version") ?? fieldAt(entry.metadata, "version");
    if (typeof value !== "string" && typeof value !== "number") continue;
    const release = String(value).trim();
    if (!release) continue;
    const rows = grouped.get(release);
    if (rows) rows.push(entry); else grouped.set(release, [entry]);
  }
  return [...grouped].map(([release, rows]) => ({ release, ...performanceSummary(rows),
    first: rows.reduce<number | null>((min, entry) => entry.timestamp ? Math.min(min ?? Infinity, entry.timestamp.getTime()) : min, null),
    last: rows.reduce<number | null>((max, entry) => entry.timestamp ? Math.max(max ?? -Infinity, entry.timestamp.getTime()) : max, null) }))
    .sort((a, b) => (a.first ?? Infinity) - (b.first ?? Infinity) || a.release.localeCompare(b.release));
}

export function compareReleases(entries: LogEntry[], field = "release", baseline?: string, candidate?: string) {
  const releases = releaseSummaries(entries, field);
  const before = baseline ? releases.find(row => row.release === baseline) : releases.at(-2);
  const after = candidate ? releases.find(row => row.release === candidate) : releases.at(-1);
  if (!before || !after) throw new Error("release comparison needs two releases with metadata; set --baseline and --candidate when needed");
  if (before.release === after.release) throw new Error("baseline and candidate release must differ");
  const change = (a: number | null, b: number | null) => a === null || b === null ? null : a === 0 ? (b === 0 ? 0 : Infinity) : (b - a) / a * 100;
  return { field, baseline: before, candidate: after,
    changes: { p95Percent: change(before.latency.p95, after.latency.p95), errorRatePoints:
      before.errorRate === null || after.errorRate === null ? null : (after.errorRate - before.errorRate) * 100 } };
}
