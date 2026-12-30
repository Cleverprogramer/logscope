import type { LogEntry } from "../types.js";
import { parseDurationMs } from "../filter.js";
import { summarize, extractDurations } from "./latency.js";
import { assertReplayableSources, extractStreamDurations, streamEntries, StreamingHistogram } from "../stream.js";
import { compileQuery } from "../query.js";

export interface AlertRule {
  name: string;
  metric: "errors" | "errorRate" | "p95Ms";
  threshold: number;
  window: string;
  level?: LogEntry["level"];
  contains?: string;
  /** Minimum time between repeated notifications for this rule. */
  cooldown?: string;
  where?: string;
}

export interface AlertResult { name: string; metric: AlertRule["metric"]; value: number | null; threshold: number; triggered: boolean; samples: number }

interface LiveRuleEvent { time: number; level: LogEntry["level"]; message: string; durations: number[] }
interface LiveRuleState { rule: AlertRule; windowMs: number; events: LiveRuleEvent[]; head: number; matches: (entry: LogEntry) => boolean }

function ruleMatcher(rule: AlertRule): (entry: LogEntry) => boolean {
  const query = rule.where ? compileQuery(rule.where) : undefined;
  return entry => (!rule.level || entry.level === rule.level) &&
    (!rule.contains || entry.message.includes(rule.contains)) && (!query || query(entry));
}

/** Incremental rolling evaluator used by `tail --rules`; retains only active windows. */
export class LiveAlertRuleEvaluator {
  private latest = -Infinity;
  private states: LiveRuleState[];

  constructor(rules: AlertRule[]) {
    this.states = rules.map(rule => ({ rule, windowMs: parseDurationMs(rule.window)!, events: [], head: 0, matches: ruleMatcher(rule) }));
  }

  push(entry: LogEntry, arrivalTime = Date.now()): AlertResult[] {
    const time = entry.timestamp?.getTime() ?? arrivalTime;
    this.latest = Math.max(this.latest, time);
    for (const state of this.states) {
      const cutoff = this.latest - state.windowMs;
      while (state.head < state.events.length && state.events[state.head]!.time < cutoff) state.head++;
      if (time >= cutoff && state.matches(entry)) {
        state.events.push({ time, level: entry.level, message: entry.message, durations: extractDurations(entry.message) });
      }
      if (state.head > 1024 && state.head * 2 > state.events.length) {
        state.events = state.events.slice(state.head);
        state.head = 0;
      }
    }
    return this.results();
  }

  results(): AlertResult[] {
    return this.states.map(({ rule, events, head }) => {
      const active = events.slice(head);
      const errors = active.reduce((count, event) => count + Number(event.level === "ERROR"), 0);
      const samples = active.length;
      const value = rule.metric === "errors" ? errors : rule.metric === "errorRate"
        ? (samples ? errors / samples : null)
        : summarize(active.flatMap(event => event.durations)).p95;
      return { name: rule.name, metric: rule.metric, value, threshold: rule.threshold,
        triggered: value !== null && value >= rule.threshold, samples };
    });
  }
}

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
    if (rule.cooldown !== undefined && (typeof rule.cooldown !== "string" || !parseDurationMs(rule.cooldown)))
      throw new Error(`alert rule ${rule.name} cooldown must be a positive duration`);
    if (rule.where !== undefined) {
      if (typeof rule.where !== "string" || !rule.where.trim()) throw new Error(`alert rule ${rule.name} where must be a query string`);
      compileQuery(rule.where);
    }
    return rule as unknown as AlertRule;
  });
}

/** Deduplicate repeated live notifications and suppress explicitly silenced rules. */
export class AlertNotificationGate {
  private lastSent = new Map<string, number>();
  private cooldowns = new Map<string, number>();
  private silenced: Set<string>;

  constructor(rules: AlertRule[], defaultCooldownMs: number, silenced: string[] = []) {
    if (!Number.isFinite(defaultCooldownMs) || defaultCooldownMs < 0) throw new Error("dedupe window must be nonnegative");
    this.silenced = new Set(silenced);
    this.cooldowns = new Map(rules.map(rule => [rule.name, rule.cooldown ? parseDurationMs(rule.cooldown)! : defaultCooldownMs]));
  }

  filter(results: AlertResult[], now = Date.now()): AlertResult[] {
    const allowed: AlertResult[] = [];
    for (const result of results) {
      if (!result.triggered || this.silenced.has("*") || this.silenced.has(result.name)) continue;
      const last = this.lastSent.get(result.name);
      if (last !== undefined && now - last < (this.cooldowns.get(result.name) ?? 60_000)) continue;
      this.lastSent.set(result.name, now);
      allowed.push(result);
    }
    return allowed;
  }
}

export function unsilencedAlerts(results: AlertResult[], silenced: string[] = []): AlertResult[] {
  const names = new Set(silenced);
  return results.filter(result => result.triggered && !names.has("*") && !names.has(result.name));
}

export function evaluateAlertRules(entries: LogEntry[], rules: AlertRule[]): AlertResult[] {
  const latest = entries.reduce<number | null>((max, entry) => entry.timestamp ? Math.max(max ?? -Infinity, entry.timestamp.getTime()) : max, null);
  return rules.map(rule => {
    const windowMs = parseDurationMs(rule.window)!;
    const ruleMatches = ruleMatcher(rule);
    const selected = entries.filter(entry => entry.timestamp && (latest === null || entry.timestamp.getTime() >= latest - windowMs) &&
      ruleMatches(entry));
    let value: number | null;
    if (rule.metric === "errors") value = selected.filter(entry => entry.level === "ERROR").length;
    else if (rule.metric === "errorRate") value = selected.length ? selected.filter(entry => entry.level === "ERROR").length / selected.length : null;
    else value = summarize(selected.flatMap(entry => extractDurations(entry.message))).p95;
    return { name: rule.name, metric: rule.metric, value, threshold: rule.threshold,
      triggered: value !== null && value >= rule.threshold, samples: selected.length };
  });
}

/** Two-pass rules evaluation; only counters and histogram bins stay in memory. */
export async function streamEvaluateAlertRules(paths: string[], rules: AlertRule[], matches?: (entry: LogEntry) => boolean,
  exclude?: string | string[]): Promise<AlertResult[]> {
  assertReplayableSources(paths);
  const ruleMatches = rules.map(ruleMatcher);
  let latest: number | null = null;
  for await (const entry of streamEntries(paths, { matches, exclude }))
    if (entry.timestamp) latest = Math.max(latest ?? -Infinity, entry.timestamp.getTime());
  const accumulators = rules.map(() => ({ samples: 0, errors: 0, durations: new StreamingHistogram() }));
  for await (const entry of streamEntries(paths, { matches, exclude })) {
    if (!entry.timestamp || latest === null) continue;
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i]!;
      if (entry.timestamp.getTime() < latest - parseDurationMs(rule.window)! ||
          !ruleMatches[i]!(entry)) continue;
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
