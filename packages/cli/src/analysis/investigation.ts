import { diffGroups } from "./diff.js";
import { performanceSummary } from "./performance.js";
import { groupEntries } from "../grouping/index.js";
import type { IncidentSnapshot } from "../snapshot.js";
import type { LogEntry } from "../types.js";

export function compareSnapshots(before: IncidentSnapshot, after: IncidentSnapshot) {
  const a = performanceSummary(before.entries);
  const b = performanceSummary(after.entries);
  const difference = (left: number | null, right: number | null) =>
    left === null || right === null ? null : right - left;
  return {
    before: { name: before.name, ...a }, after: { name: after.name, ...b },
    delta: { lines: b.lines - a.lines, errors: b.errors - a.errors,
      errorRate: difference(a.errorRate, b.errorRate), p95Ms: difference(a.latency.p95, b.latency.p95) },
    groups: diffGroups(groupEntries(before.entries), groupEntries(after.entries)),
  };
}

/** UTC calendar days or weeks beginning on Monday. Empty periods are omitted. */
export function trendPeriods(entries: LogEntry[], period: "day" | "week") {
  const day = 86_400_000;
  const groups = new Map<number, LogEntry[]>();
  for (const entry of entries) {
    if (!entry.timestamp) continue;
    const start = Math.floor(entry.timestamp.getTime() / day) * day;
    const monday = period === "week" ? start - ((new Date(start).getUTCDay() + 6) % 7) * day : start;
    const rows = groups.get(monday) ?? [];
    rows.push(entry); groups.set(monday, rows);
  }
  const sorted = [...groups].sort(([a], [b]) => a - b);
  let previous: ReturnType<typeof performanceSummary> | undefined;
  return sorted.map(([start, rows]) => {
    const summary = performanceSummary(rows);
    const delta = previous ? {
      lines: summary.lines - previous.lines,
      errorRate: summary.errorRate === null || previous.errorRate === null ? null : summary.errorRate - previous.errorRate,
      p95Ms: summary.latency.p95 === null || previous.latency.p95 === null ? null : summary.latency.p95 - previous.latency.p95,
    } : null;
    previous = summary;
    return { start: new Date(start).toISOString(), ...summary, delta };
  });
}
