import type { LogEntry } from "../types.js";
import { fieldAt } from "./fields.js";
import { performanceSummary } from "./performance.js";
import { extractStreamDurations, streamEntries, StreamingHistogram } from "../stream.js";

const ROUTE_FIELDS = ["http.route", "route", "url.path", "request.path", "path"];
const UUID = /\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi;

export function normalizeRoute(value: string): string {
  const path = value.split(/[?#]/, 1)[0]!.replace(UUID, ":id").replace(/\b\d+\b/g, ":id");
  return path || "/";
}

export function routeFor(entry: LogEntry, field?: string): string | null {
  for (const key of field ? [field] : ROUTE_FIELDS) {
    const value = fieldAt(entry.metadata, key);
    if (typeof value === "string" && value.trim()) return normalizeRoute(value.trim());
  }
  const match = entry.message.match(/\b(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/[^\s"']*)/i);
  return match?.[1] ? normalizeRoute(match[1]) : null;
}

export function routeSummaries(entries: LogEntry[], field?: string) {
  const groups = new Map<string, LogEntry[]>();
  for (const entry of entries) {
    const route = routeFor(entry, field);
    if (!route) continue;
    const rows = groups.get(route);
    if (rows) rows.push(entry); else groups.set(route, [entry]);
  }
  return [...groups].map(([route, rows]) => ({ route, ...performanceSummary(rows) }))
    .sort((a, b) => b.lines - a.lines || a.route.localeCompare(b.route));
}

/** Bounded-memory route summaries; fail clearly if route cardinality exceeds the configured cap. */
export async function streamRouteSummaries(paths: string[], field?: string, maxRoutes = 10_000,
  matches?: (entry: LogEntry) => boolean) {
  if (!Number.isSafeInteger(maxRoutes) || maxRoutes < 1) throw new Error("max routes must be a positive integer");
  const groups = new Map<string, { lines: number; errors: number; latency: StreamingHistogram }>();
  for await (const entry of streamEntries(paths, { matches })) {
    const route = routeFor(entry, field);
    if (!route) continue;
    let row = groups.get(route);
    if (!row) {
      if (groups.size >= maxRoutes) throw new Error(`route cardinality exceeded --max-routes ${maxRoutes}`);
      row = { lines: 0, errors: 0, latency: new StreamingHistogram() };
      groups.set(route, row);
    }
    row.lines++;
    if (entry.level === "ERROR") row.errors++;
    for (const duration of extractStreamDurations(entry)) row.latency.add(duration);
  }
  return [...groups].map(([route, row]) => ({ route, lines: row.lines, errors: row.errors,
    errorRate: row.lines ? row.errors / row.lines : null, latency: row.latency.summary() }))
    .sort((a, b) => b.lines - a.lines || a.route.localeCompare(b.route));
}
