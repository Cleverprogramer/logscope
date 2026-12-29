import type { LogEntry } from "../types.js";
import { extractDurations, summarize } from "./latency.js";
import { groupEntries } from "../grouping/index.js";
import { diffGroups } from "./diff.js";

export function compareBaseline(entries: LogEntry[], windowMs: number) {
  if (!Number.isFinite(windowMs) || windowMs <= 0) throw new Error("window must be positive");
  const latest = entries.reduce<number | null>((max, e) =>
    e.timestamp ? Math.max(max ?? -Infinity, e.timestamp.getTime()) : max, null);
  if (latest === null) return null;
  const boundary = latest - windowMs;
  const baseline = entries.filter(e => e.timestamp && e.timestamp.getTime() >= boundary - windowMs && e.timestamp.getTime() < boundary);
  const current = entries.filter(e => e.timestamp && e.timestamp.getTime() >= boundary);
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
