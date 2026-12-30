import { readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { computeBrief, type BriefReport } from "./commands/brief.js";
import { applyFilter, type LevelFilterOptions } from "./filter.js";
import { readLogFiles } from "./reader.js";
import { resolveQuery, type QueryOptions } from "./saved-queries.js";
import type { LogEntry } from "./types.js";

export interface SnapshotFilters extends LevelFilterOptions, QueryOptions { exclude?: string[] }
export interface IncidentSnapshot {
  version: 1;
  name: string;
  createdAt: string;
  files: string[];
  filters: SnapshotFilters;
  entries: LogEntry[];
  findings: BriefReport;
}

/** Capture the selected entries and findings so they can be reopened without the source files. */
export async function createSnapshot(path: string, files: string[], filters: SnapshotFilters, name?: string,
  severity?: { critical?: number; elevated?: number }): Promise<IncidentSnapshot> {
  if (!files.length) throw new Error("snapshot requires at least one input");
  const where = await resolveQuery(filters);
  const result = await readLogFiles(files, { exclude: filters.exclude });
  const entries = applyFilter(result.entries, { ...filters, where });
  const snapshot: IncidentSnapshot = {
    version: 1, name: name ?? basename(path), createdAt: new Date().toISOString(), files: [...files],
    filters: { ...filters, where }, entries, findings: computeBrief(entries, { severity }),
  };
  await writeFile(path, JSON.stringify(snapshot, null, 2) + "\n", { flag: "wx" });
  return snapshot;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function nullableNumber(value: unknown): boolean {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

/** Load a versioned snapshot and restore entry timestamps as Dates. */
export async function loadSnapshot(path: string): Promise<IncidentSnapshot> {
  const value: unknown = JSON.parse(await readFile(path, "utf8"));
  const invalid = () => new Error("invalid incident snapshot");
  if (!isRecord(value) || value.version !== 1 || typeof value.name !== "string" || !validDate(value.createdAt) ||
      !Array.isArray(value.files) || !value.files.every(f => typeof f === "string") || !isRecord(value.filters) ||
      !Array.isArray(value.entries) || !isRecord(value.findings)) throw invalid();
  const entries: LogEntry[] = value.entries.map((entry: unknown) => {
    if (!isRecord(entry) || !Number.isSafeInteger(entry.line) || (entry.line as number) < 0 ||
        typeof entry.raw !== "string" || typeof entry.message !== "string" || typeof entry.unparsed !== "boolean" ||
        typeof entry.level !== "string" || !["ERROR", "WARN", "INFO", "DEBUG", "UNKNOWN"].includes(entry.level) ||
        (entry.timestamp !== null && !validDate(entry.timestamp)) ||
        (entry.source !== undefined && typeof entry.source !== "string") ||
        (entry.metadata !== undefined && !isRecord(entry.metadata))) throw invalid();
    return { ...entry, timestamp: entry.timestamp === null ? null : new Date(entry.timestamp as string) } as unknown as LogEntry;
  });
  const f = value.findings;
  if (typeof f.totalLines !== "number" || typeof f.unparsedLines !== "number" || !isRecord(f.levels) ||
      !["ERROR", "WARN", "INFO", "DEBUG", "UNKNOWN"].every(level => typeof (f.levels as Record<string, unknown>)[level] === "number") ||
      !isRecord(f.timeRange) || !(f.timeRange.first === null || validDate(f.timeRange.first)) ||
      !(f.timeRange.last === null || validDate(f.timeRange.last)) ||
      !["critical", "elevated", "ok", "unknown"].includes(String(f.severity)) ||
      !Array.isArray(f.topErrors) || !f.topErrors.every(e => isRecord(e) && typeof e.count === "number" && typeof e.sample === "string") ||
      !nullableNumber(f.errorRate) || !nullableNumber(f.spanMs) || !nullableNumber(f.ratePerMin) || !nullableNumber(f.longestGapMs) ||
      !isRecord(f.latency) || typeof f.latency.count !== "number" ||
      !["p50", "p95", "p99", "max"].every(key => nullableNumber((f.latency as Record<string, unknown>)[key])) ||
      !(f.spike === null || (isRecord(f.spike) && validDate(f.spike.from) && typeof f.spike.count === "number" && nullableNumber(f.spike.score)))) throw invalid();
  return { ...value, entries } as unknown as IncidentSnapshot;
}
