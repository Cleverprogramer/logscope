import type { LogEntry } from "../types.js";
import { extractDurations, summarize } from "./latency.js";
import { groupEntries } from "../grouping/index.js";
import { diffGroups } from "./diff.js";
import { performanceSummary } from "./performance.js";
import { assertReplayableSources, BoundedGroups, extractStreamDurations, streamEntries, StreamingHistogram } from "../stream.js";
import { messageSignature, type LogGroup } from "../grouping/index.js";
import type { GroupDiff } from "./diff.js";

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

interface StreamWindowAggregate {
  lines: number;
  errors: number;
  latency: StreamingHistogram;
  groups: BoundedGroups;
}

function streamWindow(): StreamWindowAggregate { return { lines: 0, errors: 0, latency: new StreamingHistogram(), groups: new BoundedGroups(100) }; }
function addToWindow(row: StreamWindowAggregate, entry: LogEntry) {
  row.lines++;
  if (entry.level === "ERROR") row.errors++;
  for (const value of extractStreamDurations(entry)) row.latency.add(value);
  row.groups.add(entry);
}
function windowSummary(row: StreamWindowAggregate) {
  return { lines: row.lines, errors: row.errors, errorRate: row.lines ? row.errors / row.lines : null, latency: row.latency.summary() };
}
function approximateGroups(row: StreamWindowAggregate): LogGroup[] {
  return row.groups.rows().map(item => ({ level: item.level, sample: item.sample, signature: messageSignature(item.sample),
    count: item.count, firstSeen: null, lastSeen: null, lines: [] }));
}

/** Two-pass baseline comparison with bounded approximate message groups. */
export async function streamCompareBaseline(paths: string[], windowMs: number, matches?: (entry: LogEntry) => boolean,
  exclude?: string | string[]) {
  assertReplayableSources(paths);
  if (!Number.isFinite(windowMs) || windowMs <= 0) throw new Error("window must be positive");
  let latest: number | null = null;
  for await (const entry of streamEntries(paths, { matches, exclude }))
    if (entry.timestamp) latest = Math.max(latest ?? -Infinity, entry.timestamp.getTime());
  if (latest === null) return null;
  const boundary = latest - windowMs;
  const baseline = streamWindow(), current = streamWindow();
  for await (const entry of streamEntries(paths, { matches, exclude })) {
    if (!entry.timestamp) continue;
    const time = entry.timestamp.getTime();
    if (time > boundary - windowMs && time <= boundary) addToWindow(baseline, entry);
    else if (time > boundary && time <= latest) addToWindow(current, entry);
  }
  const groups = diffGroups(approximateGroups(baseline), approximateGroups(current));
  return { windowMs, boundary: new Date(boundary).toISOString(), end: new Date(latest).toISOString(),
    baseline: windowSummary(baseline), current: windowSummary(current), groups, groupsApproximate: true };
}

/** Streaming same-time comparison retaining only counters and histogram bins. */
export async function streamCompareSeasonalBaseline(paths: string[], windowMs: number, days = 7,
  matches?: (entry: LogEntry) => boolean, exclude?: string | string[]) {
  assertReplayableSources(paths);
  if (!Number.isFinite(windowMs) || windowMs <= 0) throw new Error("window must be positive");
  if (!Number.isSafeInteger(days) || days < 1 || days > 90) throw new Error("same-time days must be between 1 and 90");
  let latest: number | null = null;
  for await (const entry of streamEntries(paths, { matches, exclude }))
    if (entry.timestamp) latest = Math.max(latest ?? -Infinity, entry.timestamp.getTime());
  if (latest === null) return null;
  const start = latest - windowMs, current = streamWindow(), reference = streamWindow();
  const dayLines = new Array<number>(days).fill(0), dayErrors = new Array<number>(days).fill(0);
  for await (const entry of streamEntries(paths, { matches, exclude })) {
    if (!entry.timestamp) continue;
    const time = entry.timestamp.getTime();
    if (time > start && time <= latest) { addToWindow(current, entry); continue; }
    for (let day = 1; day <= days; day++) {
      const from = start - day * 86_400_000, to = latest - day * 86_400_000;
      if (time > from && time <= to) {
        addToWindow(reference, entry); dayLines[day - 1]!++;
        if (entry.level === "ERROR") dayErrors[day - 1]!++;
        break;
      }
    }
  }
  return { windowMs, days, end: new Date(latest).toISOString(), current: windowSummary(current),
    reference: { periods: days, populatedPeriods: dayLines.filter(lines => lines > 0).length,
      averageLines: dayLines.reduce((total, lines) => total + lines, 0) / days,
      averageErrors: dayErrors.reduce((total, errors) => total + errors, 0) / days,
      errorRate: reference.lines ? reference.errors / reference.lines : null, p95Ms: reference.latency.summary().p95 } };
}
