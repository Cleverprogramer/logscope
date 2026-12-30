import type { LogEntry } from "./types.js";
import { fieldAt } from "./analysis/fields.js";
import { groupEntries } from "./grouping/index.js";
import { serviceSummaries } from "./analysis/performance.js";
import { redactEntries } from "./redaction.js";

export function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

export function* csvRows(rows: unknown[][]): Generator<string> {
  for (const row of rows) yield row.map(csvCell).join(",") + "\r\n";
}

export const DEFAULT_EXPORT_FIELDS = ["timestamp", "level", "source", "line", "message"];
const DEFAULT_FIELDS = DEFAULT_EXPORT_FIELDS;
export function entryCsv(entries: LogEntry[], fields: string[] = DEFAULT_FIELDS): Generator<string> {
  const valid = new Set(["timestamp", "level", "source", "line", "message", "raw", "metadata"]);
  if (!fields.length || fields.some(f => !valid.has(f) && !(f.startsWith("metadata.") && f.length > 9)))
    throw new Error("invalid CSV fields; use entry fields or metadata.<path>");
  function* rows(): Generator<string> {
    yield* csvRows([fields]);
    for (const entry of entries) {
      const row = fields.map(field => {
        if (field === "timestamp") return entry.timestamp?.toISOString();
        if (field === "line") return entry.line + 1;
        if (field.startsWith("metadata.")) return fieldAt(entry.metadata, field.slice(9));
        return entry[field as keyof LogEntry];
      });
      yield* csvRows([row]);
    }
  }
  return rows();
}

/** Stream entry rows to CSV without retaining the input log in memory. */
export async function* streamEntryCsv(entries: AsyncIterable<LogEntry>, fields: string[] = DEFAULT_FIELDS,
  redact = false): AsyncGenerator<string> {
  const valid = new Set(["timestamp", "level", "source", "line", "message", "raw", "metadata"]);
  if (!fields.length || fields.some(f => !valid.has(f) && !(f.startsWith("metadata.") && f.length > 9)))
    throw new Error("invalid CSV fields; use entry fields or metadata.<path>");
  yield* csvRows([fields]);
  for await (const original of entries) {
    const entry = redact ? redactEntries([original])[0]! : original;
    const row = fields.map(field => {
      if (field === "timestamp") return entry.timestamp?.toISOString();
      if (field === "line") return entry.line + 1;
      if (field.startsWith("metadata.")) return fieldAt(entry.metadata, field.slice(9));
      return entry[field as keyof LogEntry];
    });
    yield* csvRows([row]);
  }
}

function exportValues(entry: LogEntry, fields: string[]): Record<string, unknown> {
  return Object.fromEntries(fields.map(field => {
    if (field === "timestamp") return [field, entry.timestamp?.toISOString() ?? null];
    if (field === "line") return [field, entry.line + 1];
    if (field === "metadata") return [field, entry.metadata ?? null];
    if (field.startsWith("metadata.")) return [field, fieldAt(entry.metadata, field.slice(9)) ?? null];
    return [field, entry[field as keyof LogEntry]];
  }));
}

function validateJsonlFields(fields: string[]) {
  const valid = new Set(["timestamp", "level", "source", "line", "message", "raw", "metadata"]);
  if (!fields.length || fields.some(f => !valid.has(f) && !(f.startsWith("metadata.") && f.length > 9)))
    throw new Error("invalid export fields; use entry fields or metadata.<path>");
}

/** Emit one selected entry object per line as JSON Lines. */
export function* entryJsonl(entries: Iterable<LogEntry>, fields: string[] = DEFAULT_FIELDS, redact = false): Generator<string> {
  validateJsonlFields(fields);
  for (const original of entries) {
    const entry = redact ? redactEntries([original])[0]! : original;
    yield JSON.stringify(exportValues(entry, fields)) + "\n";
  }
}

/** Stream selected entries as JSON Lines without retaining the source. */
export async function* streamEntryJsonl(entries: AsyncIterable<LogEntry>, fields: string[] = DEFAULT_FIELDS,
  redact = false): AsyncGenerator<string> {
  validateJsonlFields(fields);
  for await (const original of entries) {
    const entry = redact ? redactEntries([original])[0]! : original;
    yield JSON.stringify(exportValues(entry, fields)) + "\n";
  }
}

export function* groupCsv(entries: LogEntry[]): Generator<string> {
  yield* csvRows([["level", "count", "sample", "firstSeen", "lastSeen"]]);
  for (const group of groupEntries(entries))
    yield* csvRows([[group.level, group.count, group.sample, group.firstSeen?.toISOString(), group.lastSeen?.toISOString()]]);
}

export function* serviceCsv(entries: LogEntry[]): Generator<string> {
  yield* csvRows([["service", "lines", "errors", "errorPercent", "p95Ms", "durationSamples"]]);
  for (const s of serviceSummaries(entries))
    yield* csvRows([[s.service, s.lines, s.errors, s.errorRate === null ? null : s.errorRate * 100, s.latency.p95, s.latency.count]]);
}

export function* streamGroupCsv(groups: Array<{ level: string; count: number; error: number; sample: string }>): Generator<string> {
  yield* csvRows([["level", "count_estimate", "max_overcount", "sample"]]);
  for (const group of groups) yield* csvRows([[group.level, group.count, group.error, group.sample]]);
}

export function* streamServiceCsv(services: Array<{ service: string; lines: number; errors: number; errorRate: number | null;
  latency: { p95: number | null; count: number } }>): Generator<string> {
  yield* csvRows([["service", "lines", "errors", "errorPercent", "p95Ms", "durationSamples"]]);
  for (const row of services)
    yield* csvRows([[row.service, row.lines, row.errors, row.errorRate === null ? null : row.errorRate * 100, row.latency.p95, row.latency.count]]);
}
