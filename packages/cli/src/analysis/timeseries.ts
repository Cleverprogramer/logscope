import type { LogEntry, LogLevel } from "../types.js";
import { extractDurations } from "./latency.js";
import { fieldAt } from "./fields.js";
import { routeFor } from "./routes.js";
import { extractStreamDurations, streamEntries, StreamingHistogram } from "../stream.js";

export type TimeSeriesDimension = "service" | "route" | "status";
export interface TimeSeriesOptions { by?: TimeSeriesDimension; field?: string }

export interface TimeBucket {
  start: string; end: string; lines: number;
  by?: TimeSeriesDimension; dimension?: string;
  levels: Record<LogLevel, number>;
  errors: number; errorRate: number | null;
  latency: { count: number; p50: number | null; p95: number | null; p99: number | null; max: number | null };
}

interface BucketState {
  start: number; by?: TimeSeriesDimension; dimension?: string; lines: number;
  levels: Record<LogLevel, number>; errors: number; latency: StreamingHistogram;
}

function bucketState(start: number, by?: TimeSeriesDimension, dimension?: string): BucketState {
  return { start, by, dimension, lines: 0, levels: { ERROR: 0, WARN: 0, INFO: 0, DEBUG: 0, UNKNOWN: 0 }, errors: 0,
    latency: new StreamingHistogram() };
}

function addEntry(state: BucketState, entry: LogEntry, durations: number[]) {
  state.lines++; state.levels[entry.level]++;
  if (entry.level === "ERROR") state.errors++;
  for (const duration of durations) state.latency.add(duration);
}

function dimensionFor(entry: LogEntry, options: TimeSeriesOptions): string | undefined {
  if (!options.by) return undefined;
  if (options.by === "route") return routeFor(entry, options.field) ?? undefined;
  const keys = options.by === "service" ? ["service.name", "service", "app", "application"] :
    ["http.status_code", "http.statusCode", "status_code", "statusCode", "status"];
  const value = options.field ? fieldAt(entry.metadata, options.field) : keys.map(key => fieldAt(entry.metadata, key)).find(item => item !== undefined);
  return value === undefined || value === null || !String(value).trim() ? "unknown" : String(value).trim();
}

function finishBuckets(rows: Map<string, BucketState>, intervalMs: number): TimeBucket[] {
  return [...rows.values()].sort((a, b) => a.start - b.start || (a.dimension ?? "").localeCompare(b.dimension ?? "")).map(row => ({
    start: new Date(row.start).toISOString(), end: new Date(row.start + intervalMs).toISOString(),
    ...(row.by ? { by: row.by, dimension: row.dimension } : {}),
    lines: row.lines, levels: row.levels, errors: row.errors, errorRate: row.lines ? row.errors / row.lines : null,
    latency: row.latency.summary(),
  }));
}

function addToBuckets(rows: Map<string, BucketState>, entry: LogEntry, intervalMs: number,
  maxBuckets: number, options: TimeSeriesOptions, durations: number[]) {
  if (!entry.timestamp) return;
  const dimension = dimensionFor(entry, options);
  if (options.by === "route" && dimension === undefined) return;
  const start = Math.floor(entry.timestamp.getTime() / intervalMs) * intervalMs;
  const key = JSON.stringify([start, dimension]);
  let row = rows.get(key);
  if (!row) {
    if (rows.size >= maxBuckets) throw new Error(`time series bucket limit exceeded (${maxBuckets}); use a wider --interval or raise --max-buckets`);
    row = bucketState(start, options.by, dimension); rows.set(key, row);
  }
  addEntry(row, entry, durations);
}

/** Aggregate timestamped entries into fixed UTC intervals, optionally split by a dimension. */
export function timeBuckets(entries: LogEntry[], intervalMs: number, maxBuckets = 100_000,
  options: TimeSeriesOptions = {}): TimeBucket[] {
  validate(intervalMs, maxBuckets);
  const rows = new Map<string, BucketState>();
  for (const entry of entries) addToBuckets(rows, entry, intervalMs, maxBuckets, options, extractDurations(entry.message).slice(0, 1));
  return finishBuckets(rows, intervalMs);
}

/** Stream fixed time buckets while retaining only the configured bucket/dimension cap. */
export async function streamTimeBuckets(paths: string[], intervalMs: number, maxBuckets = 100_000,
  matches?: (entry: LogEntry) => boolean, options: TimeSeriesOptions = {},
  exclude?: string | string[]): Promise<TimeBucket[]> {
  validate(intervalMs, maxBuckets);
  const rows = new Map<string, BucketState>();
  for await (const entry of streamEntries(paths, { matches, exclude }))
    addToBuckets(rows, entry, intervalMs, maxBuckets, options, extractStreamDurations(entry).slice(0, 1));
  return finishBuckets(rows, intervalMs);
}

function validate(intervalMs: number, maxBuckets: number) {
  if (!Number.isSafeInteger(intervalMs) || intervalMs <= 0) throw new Error("interval must be a positive whole number of milliseconds");
  if (!Number.isSafeInteger(maxBuckets) || maxBuckets < 1) throw new Error("max buckets must be a positive integer");
}
