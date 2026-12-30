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

const DEFAULT_FIELDS = ["timestamp", "level", "source", "line", "message"];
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
