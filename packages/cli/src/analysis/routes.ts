import type { LogEntry } from "../types.js";
import { fieldAt } from "./fields.js";
import { performanceSummary } from "./performance.js";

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
