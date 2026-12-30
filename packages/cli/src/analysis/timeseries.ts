import type { LogEntry, LogLevel } from "../types.js";
import { extractDurations } from "./latency.js";
import { extractStreamDurations, streamEntries, StreamingHistogram } from "../stream.js";

export interface TimeBucket {
  start: string; end: string; lines: number;
  levels: Record<LogLevel, number>;
  errors: number; errorRate: number | null;
  latency: { count: number; p50: number | null; p95: number | null; p99: number | null; max: number | null };
}

interface BucketState {
  start: number; lines: number; levels: Record<LogLevel, number>; errors: number; latency: StreamingHistogram;
}

function bucketState(start: number): BucketState {
  return { start, lines: 0, levels: { ERROR: 0, WARN: 0, INFO: 0, DEBUG: 0, UNKNOWN: 0 }, errors: 0,
    latency: new StreamingHistogram() };
}

function addEntry(state: BucketState, entry: LogEntry, durations: number[]) {
  state.lines++; state.levels[entry.level]++;
  if (entry.level === "ERROR") state.errors++;
  for (const duration of durations) state.latency.add(duration);
}

function finishBuckets(rows: Map<number, BucketState>, intervalMs: number): TimeBucket[] {
  return [...rows.values()].sort((a, b) => a.start - b.start).map(row => ({
    start: new Date(row.start).toISOString(), end: new Date(row.start + intervalMs).toISOString(),
    lines: row.lines, levels: row.levels, errors: row.errors, errorRate: row.lines ? row.errors / row.lines : null,
    latency: row.latency.summary(),
  }));
}

/** Aggregate timestamped entries into fixed UTC epoch-aligned intervals. */
export function timeBuckets(entries: LogEntry[], intervalMs: number, maxBuckets = 100_000): TimeBucket[] {
  validate(intervalMs, maxBuckets);
  const rows = new Map<number, BucketState>();
  for (const entry of entries) {
    if (!entry.timestamp) continue;
    const start = Math.floor(entry.timestamp.getTime() / intervalMs) * intervalMs;
    let row = rows.get(start);
    if (!row) {
      if (rows.size >= maxBuckets) throw new Error(`time series bucket limit exceeded (${maxBuckets}); use a wider --interval or raise --max-buckets`);
      row = bucketState(start); rows.set(start, row);
    }
    addEntry(row, entry, extractDurations(entry.message).slice(0, 1));
  }
  return finishBuckets(rows, intervalMs);
}

/** Stream fixed time buckets while retaining only the configured bucket cap. */
export async function streamTimeBuckets(paths: string[], intervalMs: number, maxBuckets = 100_000,
  matches?: (entry: LogEntry) => boolean): Promise<TimeBucket[]> {
  validate(intervalMs, maxBuckets);
  const rows = new Map<number, BucketState>();
  for await (const entry of streamEntries(paths, { matches })) {
    if (!entry.timestamp) continue;
    const start = Math.floor(entry.timestamp.getTime() / intervalMs) * intervalMs;
    let row = rows.get(start);
    if (!row) {
      if (rows.size >= maxBuckets) throw new Error(`time series bucket limit exceeded (${maxBuckets}); use a wider --interval or raise --max-buckets`);
      row = bucketState(start); rows.set(start, row);
    }
    addEntry(row, entry, extractStreamDurations(entry).slice(0, 1));
  }
  return finishBuckets(rows, intervalMs);
}

function validate(intervalMs: number, maxBuckets: number) {
  if (!Number.isSafeInteger(intervalMs) || intervalMs <= 0) throw new Error("interval must be a positive whole number of milliseconds");
  if (!Number.isSafeInteger(maxBuckets) || maxBuckets < 1) throw new Error("max buckets must be a positive integer");
}
