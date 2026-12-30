import type { LogEntry } from "../types.js";
import { parseDurationMs } from "../filter.js";
import { summarize, extractDurations } from "./latency.js";
import { extractStreamDurations, streamEntries, StreamingHistogram } from "../stream.js";

export interface AlertRule {
  name: string;
  metric: "errors" | "errorRate" | "p95Ms";
  threshold: number;
  window: string;
  level?: LogEntry["level"];
  contains?: string;
}

export interface AlertResult { name: string; metric: AlertRule["metric"]; value: number | null; threshold: number; triggered: boolean; samples: number }

export function validateAlertRules(value: unknown): AlertRule[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error("alert rules must be a non-empty JSON array");
  const allowed = new Set(["ERROR", "WARN", "INFO", "DEBUG", "UNKNOWN"]);
  return value.map((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`alert rule ${index + 1} must be an object`);
    const rule = raw as Record<string, unknown>;
    if (typeof rule.name !== "string" || !rule.name.trim()) throw new Error(`alert rule ${index + 1} needs a name`);
    if (!["errors", "errorRate", "p95Ms"].includes(String(rule.metric))) throw new Error(`alert rule ${rule.name} has an invalid metric`);
    if (typeof rule.threshold !== "number" || !Number.isFinite(rule.threshold) || rule.threshold < 0) throw new Error(`alert rule ${rule.name} needs a nonnegative threshold`);
    if (typeof rule.window !== "string" || !parseDurationMs(rule.window)) throw new Error(`alert rule ${rule.name} needs a duration window`);
    if (rule.level !== undefined && (typeof rule.level !== "string" || !allowed.has(rule.level))) throw new Error(`alert rule ${rule.name} has an invalid level`);
    if (rule.contains !== undefined && typeof rule.contains !== "string") throw new Error(`alert rule ${rule.name} contains must be a string`);
    return rule as unknown as AlertRule;
  });
}

export function evaluateAlertRules(entries: LogEntry[], rules: AlertRule[]): AlertResult[] {
  const latest = entries.reduce<number | null>((max, entry) => entry.timestamp ? Math.max(max ?? -Infinity, entry.timestamp.getTime()) : max, null);
  return rules.map(rule => {
    const windowMs = parseDurationMs(rule.window)!;
    const selected = entries.filter(entry => entry.timestamp && (latest === null || entry.timestamp.getTime() >= latest - windowMs) &&
      (!rule.level || entry.level === rule.level) && (!rule.contains || entry.message.includes(rule.contains)));
    let value: number | null;
    if (rule.metric === "errors") value = selected.filter(entry => entry.level === "ERROR").length;
    else if (rule.metric === "errorRate") value = selected.length ? selected.filter(entry => entry.level === "ERROR").length / selected.length : null;
    else value = summarize(selected.flatMap(entry => extractDurations(entry.message))).p95;
    return { name: rule.name, metric: rule.metric, value, threshold: rule.threshold,
      triggered: value !== null && value >= rule.threshold, samples: selected.length };
  });
}

/** Two-pass rules evaluation; only counters and histogram bins stay in memory. */
export async function streamEvaluateAlertRules(paths: string[], rules: AlertRule[], matches?: (entry: LogEntry) => boolean): Promise<AlertResult[]> {
  let latest: number | null = null;
  for await (const entry of streamEntries(paths, { matches }))
    if (entry.timestamp) latest = Math.max(latest ?? -Infinity, entry.timestamp.getTime());
  const accumulators = rules.map(() => ({ samples: 0, errors: 0, durations: new StreamingHistogram() }));
  for await (const entry of streamEntries(paths, { matches })) {
    if (!entry.timestamp || latest === null) continue;
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i]!;
      if (entry.timestamp.getTime() < latest - parseDurationMs(rule.window)! ||
          (rule.level && entry.level !== rule.level) || (rule.contains && !entry.message.includes(rule.contains))) continue;
      const row = accumulators[i]!;
      row.samples++;
      if (entry.level === "ERROR") row.errors++;
      for (const duration of extractStreamDurations(entry)) row.durations.add(duration);
    }
  }
  return rules.map((rule, index) => {
    const row = accumulators[index]!;
    const value = rule.metric === "errors" ? row.errors : rule.metric === "errorRate"
      ? (row.samples ? row.errors / row.samples : null) : row.durations.summary().p95;
    return { name: rule.name, metric: rule.metric, value, threshold: rule.threshold,
      triggered: value !== null && value >= rule.threshold, samples: row.samples };
  });
}
