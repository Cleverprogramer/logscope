import type { LogEntry } from "../types.js";
import { extractDurations, summarize, type LatencyStats } from "./latency.js";
import { fieldAt } from "./fields.js";

export interface PerformanceSummary {
  lines: number;
  errors: number;
  errorRate: number | null;
  latency: LatencyStats;
}

function durationSample(entry: LogEntry): number | null {
  for (const key of ["duration_ms", "durationMs", "latency_ms", "latencyMs"]) {
    const value = fieldAt(entry.metadata, key);
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
  }
  return extractDurations(entry.message)[0] ?? null;
}

export function performanceSummary(entries: LogEntry[]): PerformanceSummary {
  let errors = 0;
  const samples: number[] = [];
  for (const entry of entries) {
    if (entry.level === "ERROR") errors++;
    const duration = durationSample(entry);
    if (duration !== null && Number.isFinite(duration)) samples.push(duration);
  }
  return {
    lines: entries.length, errors,
    errorRate: entries.length ? errors / entries.length : null,
    latency: summarize(samples),
  };
}

export interface BudgetLimits { p95Ms?: number; errorPercent?: number; minSamples?: number }
export interface BudgetCheck {
  metric: "p95Ms" | "errorPercent";
  limit: number;
  actual: number | null;
  status: "pass" | "fail" | "insufficient";
}

export function checkBudgets(summary: PerformanceSummary, limits: BudgetLimits): BudgetCheck[] {
  const { p95Ms, errorPercent, minSamples = 1 } = limits;
  if (!Number.isSafeInteger(minSamples) || minSamples < 1) throw new Error("min samples must be a positive integer");
  if (p95Ms === undefined && errorPercent === undefined) throw new Error("provide at least one budget");
  if (p95Ms !== undefined && (!Number.isFinite(p95Ms) || p95Ms < 0)) throw new Error("p95 budget must be nonnegative");
  if (errorPercent !== undefined && (!Number.isFinite(errorPercent) || errorPercent < 0 || errorPercent > 100)) throw new Error("error budget must be between 0 and 100");
  const checks: BudgetCheck[] = [];
  const add = (metric: BudgetCheck["metric"], limit: number, actual: number | null, samples: number) => {
    checks.push({ metric, limit, actual, status: actual === null || samples < minSamples ? "insufficient" : actual > limit ? "fail" : "pass" });
  };
  if (p95Ms !== undefined) add("p95Ms", p95Ms, summary.latency.p95, summary.latency.count);
  if (errorPercent !== undefined) add("errorPercent", errorPercent, summary.errorRate === null ? null : summary.errorRate * 100, summary.lines);
  return checks;
}

export function serviceSummaries(entries: LogEntry[], field?: string, mapping: Record<string, string> = {}) {
  const groups = new Map<string, LogEntry[]>();
  for (const entry of entries) {
    const candidates = field ? [field] : ["service.name", "service", "app", "application"];
    let name = "unknown";
    for (const key of candidates) {
      const value = fieldAt(entry.metadata, key);
      if (typeof value === "string" && value.trim()) { name = value; break; }
    }
    name = mapping[name] ?? name;
    const group = groups.get(name);
    if (group) group.push(entry);
    else groups.set(name, [entry]);
  }
  return [...groups].map(([service, rows]) => ({ service, ...performanceSummary(rows) }))
    .sort((a, b) => b.lines - a.lines || a.service.localeCompare(b.service));
}
