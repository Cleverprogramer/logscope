import { performanceSummary, type PerformanceSummary } from "./performance.js";
import type { LogEntry } from "../types.js";

export interface RegressionLimits { p95Increase?: number; errorIncrease?: number; minSamples?: number }
export interface RegressionCheck {
  metric: "p95" | "errorRate";
  before: number | null;
  after: number | null;
  increase: number | null;
  limit: number;
  status: "pass" | "regression" | "insufficient";
}

/** Latency change is relative percent. Error rate change is percentage points. */
export function comparePerformance(before: LogEntry[], after: LogEntry[], limits: RegressionLimits) {
  const { p95Increase, errorIncrease, minSamples = 1 } = limits;
  if (!Number.isSafeInteger(minSamples) || minSamples < 1) throw new Error("min samples must be a positive integer");
  if (p95Increase === undefined && errorIncrease === undefined) throw new Error("enable at least one regression check");
  for (const limit of [p95Increase, errorIncrease])
    if (limit !== undefined && (!Number.isFinite(limit) || limit < 0)) throw new Error("regression limits must be nonnegative");
  const baseline = performanceSummary(before), current = performanceSummary(after);
  const checks: RegressionCheck[] = [];
  function add(metric: RegressionCheck["metric"], a: number | null, b: number | null,
    samplesA: number, samplesB: number, limit: number, change: (a: number, b: number) => number | null) {
    const enough = a !== null && b !== null && samplesA >= minSamples && samplesB >= minSamples;
    const increase = enough ? change(a!, b!) : null;
    const zeroBaselineIncrease = enough && increase === null && b! > a!;
    checks.push({ metric, before: a, after: b, increase, limit,
      status: !enough ? "insufficient" : zeroBaselineIncrease || (increase !== null && increase > limit) ? "regression" : "pass" });
  }
  if (p95Increase !== undefined) add("p95", baseline.latency.p95, current.latency.p95,
    baseline.latency.count, current.latency.count, p95Increase,
    (a, b) => a === 0 ? b === 0 ? 0 : null : (b - a) / a * 100);
  if (errorIncrease !== undefined) add("errorRate", baseline.errorRate, current.errorRate,
    baseline.lines, current.lines, errorIncrease, (a, b) => (b - a) * 100);
  return { baseline, current, checks };
}

export function regressionExitCode(checks: RegressionCheck[]) {
  return checks.some(c => c.status === "regression") ? 1 : checks.some(c => c.status === "insufficient") ? 2 : 0;
}
