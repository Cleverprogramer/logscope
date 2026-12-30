import type { LogEntry } from "../types.js";
import { fieldAt } from "./fields.js";
import { performanceSummary } from "./performance.js";
import { extractStreamDurations, streamEntries, StreamingHistogram } from "../stream.js";

const ROUTE_FIELDS = ["http.route", "route", "url.path", "request.path", "path"];
const SERVICE_FIELDS = ["service.name", "service", "app", "application"];
const STATUS_FIELDS = ["http.status_code", "http.statusCode", "status_code", "statusCode", "status"];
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

export interface RouteBreakdownOptions { routeField?: string; serviceField?: string; statusField?: string; byService?: boolean; byStatus?: boolean }

function dimension(entry: LogEntry, field: string | undefined, defaults: string[]): string {
  for (const key of field ? [field] : defaults) {
    const value = fieldAt(entry.metadata, key);
    if ((typeof value === "string" || typeof value === "number") && String(value).trim()) return String(value).trim();
  }
  return "unknown";
}

/** Aggregate routes with optional service and response-status dimensions. */
export function routeBreakdowns(entries: LogEntry[], options: RouteBreakdownOptions = {}) {
  const groups = new Map<string, { service: string; route: string; status: string; entries: LogEntry[] }>();
  for (const entry of entries) {
    const route = routeFor(entry, options.routeField);
    if (!route) continue;
    const service = options.byService ? dimension(entry, options.serviceField, SERVICE_FIELDS) : "all";
    const status = options.byStatus ? dimension(entry, options.statusField, STATUS_FIELDS) : "all";
    const key = JSON.stringify([service, route, status]);
    let group = groups.get(key);
    if (!group) { group = { service, route, status, entries: [] }; groups.set(key, group); }
    group.entries.push(entry);
  }
  return [...groups.values()].map(group => ({
    ...(options.byService ? { service: group.service } : {}), route: group.route,
    ...(options.byStatus ? { status: group.status } : {}), ...performanceSummary(group.entries),
  })).sort((a, b) => b.lines - a.lines || ((a.service ?? "").localeCompare(b.service ?? "")) || a.route.localeCompare(b.route));
}

/** Bounded-memory route summaries; fail clearly if route cardinality exceeds the configured cap. */
export async function streamRouteSummaries(paths: string[], field?: string, maxRoutes = 10_000,
  matches?: (entry: LogEntry) => boolean, exclude?: string | string[]) {
  if (!Number.isSafeInteger(maxRoutes) || maxRoutes < 1) throw new Error("max routes must be a positive integer");
  const groups = new Map<string, { lines: number; errors: number; latency: StreamingHistogram }>();
  for await (const entry of streamEntries(paths, { matches, exclude })) {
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

/** Bounded-memory route breakdown by optional service and response status. */
export async function streamRouteBreakdowns(paths: string[], options: RouteBreakdownOptions = {}, maxRoutes = 10_000,
  matches?: (entry: LogEntry) => boolean, exclude?: string | string[]) {
  if (!Number.isSafeInteger(maxRoutes) || maxRoutes < 1) throw new Error("max routes must be a positive integer");
  const groups = new Map<string, { service: string; route: string; status: string; lines: number; errors: number; latency: StreamingHistogram }>();
  for await (const entry of streamEntries(paths, { matches, exclude })) {
    const route = routeFor(entry, options.routeField);
    if (!route) continue;
    const service = options.byService ? dimension(entry, options.serviceField, SERVICE_FIELDS) : "all";
    const status = options.byStatus ? dimension(entry, options.statusField, STATUS_FIELDS) : "all";
    const key = JSON.stringify([service, route, status]);
    let row = groups.get(key);
    if (!row) {
      if (groups.size >= maxRoutes) throw new Error(`route breakdown cardinality exceeded --max-routes ${maxRoutes}`);
      row = { service, route, status, lines: 0, errors: 0, latency: new StreamingHistogram() };
      groups.set(key, row);
    }
    row.lines++;
    if (entry.level === "ERROR") row.errors++;
    for (const duration of extractStreamDurations(entry)) row.latency.add(duration);
  }
  return [...groups.values()].map(row => ({
    ...(options.byService ? { service: row.service } : {}), route: row.route,
    ...(options.byStatus ? { status: row.status } : {}), lines: row.lines, errors: row.errors,
    errorRate: row.lines ? row.errors / row.lines : null, latency: row.latency.summary(),
  })).sort((a, b) => b.lines - a.lines || ((a.service ?? "").localeCompare(b.service ?? "")) || a.route.localeCompare(b.route));
}
