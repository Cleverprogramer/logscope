import type { LogEntry } from "../types.js";
import { extractDurations, summarize } from "./latency.js";
import { groupEntries } from "../grouping/index.js";
import { diffGroups } from "./diff.js";
import { performanceSummary } from "./performance.js";

export function compareBaseline(entries: LogEntry[], windowMs: number) {
  if (!Number.isFinite(windowMs) || windowMs <= 0) throw new Error("window must be positive");
  const latest = entries.reduce<number | null>((max, e) =>
    e.timestamp ? Math.max(max ?? -Infinity, e.timestamp.getTime()) : max, null);
  if (latest === null) return null;
  const boundary = latest - windowMs;
  const baseline = entries.filter(e => e.timestamp && e.timestamp.getTime() > boundary - windowMs && e.timestamp.getTime() <= boundary);
  const current = entries.filter(e => e.timestamp && e.timestamp.getTime() > boundary);
  const summarizeWindow = (items: LogEntry[]) => ({
    lines: items.length,
    errors: items.filter(e => e.level === "ERROR").length,
    errorRate: items.length ? items.filter(e => e.level === "ERROR").length / items.length : null,
    latency: summarize(items.flatMap(e => extractDurations(e.message))),
  });
  return {
    windowMs, boundary: new Date(boundary).toISOString(), end: new Date(latest).toISOString(),
    baseline: summarizeWindow(baseline), current: summarizeWindow(current),
    groups: diffGroups(groupEntries(baseline), groupEntries(current)),
  };
}

/** Compare the latest window with the same UTC time slice on prior days. */
export function compareSeasonalBaseline(entries: LogEntry[], windowMs: number, days = 7) {
  if (!Number.isFinite(windowMs) || windowMs <= 0) throw new Error("window must be positive");
  if (!Number.isSafeInteger(days) || days < 1 || days > 90) throw new Error("same-time days must be between 1 and 90");
  const latest = entries.reduce<number | null>((max, entry) => entry.timestamp ? Math.max(max ?? -Infinity, entry.timestamp.getTime()) : max, null);
  if (latest === null) return null;
  const currentStart = latest - windowMs;
  const current = entries.filter(entry => entry.timestamp && entry.timestamp.getTime() > currentStart && entry.timestamp.getTime() <= latest);
  const previous = Array.from({ length: days }, (_, index) => {
    const shift = (index + 1) * 86_400_000;
    const start = currentStart - shift, end = latest - shift;
    return entries.filter(entry => entry.timestamp && entry.timestamp.getTime() > start && entry.timestamp.getTime() <= end);
  });
  const referenceEntries = previous.flat();
  const summary = performanceSummary(referenceEntries);
  return {
    windowMs, days, end: new Date(latest).toISOString(), current: performanceSummary(current),
    reference: { periods: previous.length, populatedPeriods: previous.filter(rows => rows.length > 0).length,
      averageLines: previous.reduce((total, rows) => total + rows.length, 0) / days,
      averageErrors: previous.reduce((total, rows) => total + rows.filter(row => row.level === "ERROR").length, 0) / days,
      errorRate: summary.errorRate, p95Ms: summary.latency.p95 },
  };
}
