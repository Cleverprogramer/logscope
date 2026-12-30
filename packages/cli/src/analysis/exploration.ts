import { fieldAt } from "./fields.js";
import { extractStreamDurations, StreamingHistogram } from "../stream.js";
import type { LogEntry } from "../types.js";

export function entryField(entry: LogEntry, field: string): unknown {
  if (field === "level" || field === "source" || field === "message" || field === "unparsed" || field === "raw") return entry[field];
  if (field === "line") return entry.line + 1;
  if (field === "timestamp") return entry.timestamp?.toISOString();
  return fieldAt(entry.metadata, field.startsWith("metadata.") ? field.slice(9) : field);
}

function label(value: unknown): string {
  return value === undefined || value === null ? "(missing)" : typeof value === "object" ? JSON.stringify(value) : String(value);
}

export async function pivotEntries(entries: AsyncIterable<LogEntry>, rowField: string, columnField: string, maxCells = 1000) {
  if (!Number.isSafeInteger(maxCells) || maxCells < 1) throw new Error("max cells must be a positive integer");
  const cells = new Map<string, { row: string; column: string; count: number }>();
  for await (const entry of entries) {
    const row = label(entryField(entry, rowField)), column = label(entryField(entry, columnField));
    const key = JSON.stringify([row, column]);
    const cell = cells.get(key);
    if (cell) cell.count++;
    else {
      if (cells.size >= maxCells) throw new Error("pivot cell limit exceeded; raise --max-cells or choose broader fields");
      cells.set(key, { row, column, count: 1 });
    }
  }
  return [...cells.values()].sort((a, b) => a.row.localeCompare(b.row) || a.column.localeCompare(b.column));
}

/** Seeded reservoir sampling, returned in original input order. */
export async function sampleEntries(entries: AsyncIterable<LogEntry>, size: number, seed: number) {
  if (!Number.isSafeInteger(size) || size < 1 || size > 100_000 || !Number.isSafeInteger(seed))
    throw new Error("sample size must be 1 to 100000 and seed must be an integer");
  let state = seed >>> 0, seen = 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  const reservoir: Array<{ index: number; entry: LogEntry }> = [];
  for await (const entry of entries) {
    const index = seen++;
    if (index < size) reservoir.push({ index, entry });
    else {
      const slot = Math.floor(random() * seen);
      if (slot < size) reservoir[slot] = { index, entry };
    }
  }
  return reservoir.sort((a, b) => a.index - b.index).map(row => row.entry);
}

export async function qualityProfile(entries: AsyncIterable<LogEntry>) {
  const sources = new Map<string, { entries: number; untimed: number; unparsed: number; unknownLevel: number;
    outOfOrder: number; consecutiveDuplicates: number; lastTime: number | null; lastRaw: string | null }>();
  for await (const entry of entries) {
    const source = entry.source ?? "(input)";
    if (!sources.has(source) && sources.size >= 10_000) throw new Error("source limit exceeded");
    const row = sources.get(source) ?? { entries: 0, untimed: 0, unparsed: 0, unknownLevel: 0,
      outOfOrder: 0, consecutiveDuplicates: 0, lastTime: null, lastRaw: null };
    row.entries++;
    if (!entry.timestamp) row.untimed++;
    else {
      const time = entry.timestamp.getTime();
      if (row.lastTime !== null && time < row.lastTime) row.outOfOrder++;
      row.lastTime = time;
    }
    if (entry.unparsed) row.unparsed++;
    if (entry.level === "UNKNOWN") row.unknownLevel++;
    if (row.lastRaw === entry.raw) row.consecutiveDuplicates++;
    row.lastRaw = entry.raw;
    sources.set(source, row);
  }
  return [...sources].map(([source, { lastTime, lastRaw, ...counts }]) => ({ source, ...counts }));
}

export async function profileFields(entries: AsyncIterable<LogEntry>, maxFields = 100, maxValues = 20) {
  if (![maxFields, maxValues].every(n => Number.isSafeInteger(n) && n > 0)) throw new Error("field and value limits must be positive integers");
  const fields = new Map<string, { present: number; types: Set<string>; values: Map<string, number>; truncated: boolean }>();
  let total = 0;
  for await (const entry of entries) {
    total++;
    const visited = new Set<string>();
    const visit = (value: unknown, path: string, depth: number) => {
      if (depth > 5 || value === undefined) return;
      if (value !== null && typeof value === "object" && !Array.isArray(value)) {
        for (const [key, child] of Object.entries(value)) visit(child, path ? path + "." + key : key, depth + 1);
        return;
      }
      if (!path || visited.has(path)) return;
      visited.add(path);
      let row = fields.get(path);
      if (!row) {
        if (fields.size >= maxFields) throw new Error("field limit exceeded; raise --max-fields");
        row = { present: 0, types: new Set(), values: new Map(), truncated: false }; fields.set(path, row);
      }
      row.present++;
      row.types.add(value === null ? "null" : Array.isArray(value) ? "array" : typeof value);
      const key = JSON.stringify(value);
      if (row.values.has(key)) row.values.set(key, row.values.get(key)! + 1);
      else if (row.values.size < maxValues) row.values.set(key, 1);
      else row.truncated = true;
    };
    visit(entry.metadata, "", 0);
  }
  return [...fields].sort(([a], [b]) => a.localeCompare(b)).map(([field, row]) => ({
    field, present: row.present, missing: total - row.present, types: [...row.types].sort(),
    values: [...row.values].map(([value, count]) => ({ value: JSON.parse(value), count })).sort((a, b) => b.count - a.count),
    truncated: row.truncated,
  }));
}

export async function compareWindows(entries: AsyncIterable<LogEntry>, bounds: [number, number, number, number]) {
  const [a, b, c, d] = bounds;
  if (!bounds.every(Number.isFinite) || a >= b || c >= d || b > c)
    throw new Error("windows must be valid, ordered and nonoverlapping");
  const make = () => ({ lines: 0, errors: 0, latency: new StreamingHistogram() });
  const baseline = make(), current = make();
  for await (const entry of entries) {
    const time = entry.timestamp?.getTime();
    if (time === undefined) continue;
    const row = time >= a && time < b ? baseline : time >= c && time < d ? current : null;
    if (!row) continue;
    row.lines++;
    if (entry.level === "ERROR") row.errors++;
    for (const ms of extractStreamDurations(entry)) row.latency.add(ms);
  }
  const finish = (row: ReturnType<typeof make>, start: number, end: number) => ({
    start: new Date(start).toISOString(), end: new Date(end).toISOString(), lines: row.lines, errors: row.errors,
    errorRate: row.lines ? row.errors / row.lines : null, latency: row.latency.summary(),
  });
  const before = finish(baseline, a, b), after = finish(current, c, d);
  return { before, after, delta: { lines: after.lines - before.lines, errors: after.errors - before.errors,
    errorRate: before.errorRate === null || after.errorRate === null ? null : after.errorRate - before.errorRate,
    p95Ms: before.latency.p95 === null || after.latency.p95 === null ? null : after.latency.p95 - before.latency.p95 } };
}

/** Inclusive upper bounds followed by an overflow bucket. */
export async function latencyHistogram(entries: AsyncIterable<LogEntry>, bounds: number[]) {
  if (!bounds.length || bounds.some((n, i) => !Number.isFinite(n) || n < 0 || (i > 0 && n <= bounds[i - 1]!)))
    throw new Error("histogram bounds must be increasing nonnegative milliseconds");
  const counts = Array<number>(bounds.length + 1).fill(0);
  for await (const entry of entries) for (const ms of extractStreamDurations(entry)) {
    const index = bounds.findIndex(bound => ms <= bound);
    counts[index < 0 ? bounds.length : index]!++;
  }
  return counts.map((count, i) => ({ upperMs: bounds[i] ?? null, count }));
}
