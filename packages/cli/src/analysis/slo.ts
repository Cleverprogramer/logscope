import type { LogEntry } from "../types.js";
import { assertReplayableSources, extractStreamDurations, streamEntries, StreamingHistogram } from "../stream.js";

export interface SloWindow {
  windowMs: number;
  start: string;
  end: string;
  total: number;
  bad: number;
  observedErrorRate: number;
  allowedErrorRate: number;
  burnRate: number;
  status: "ok" | "alert" | "page";
}

export interface LatencySloWindow {
  windowMs: number; start: string; end: string; total: number; bad: number;
  observedLatencyErrorRate: number; allowedErrorRate: number; burnRate: number;
  p95Ms: number | null; status: "ok" | "alert" | "page";
}

function validateLatencySlo(targetPercent: number, thresholdMs: number, windowsMs: number[]) {
  if (!Number.isFinite(targetPercent) || targetPercent <= 0 || targetPercent >= 100)
    throw new Error("latency SLO target must be greater than 0 and less than 100");
  if (!Number.isFinite(thresholdMs) || thresholdMs < 0) throw new Error("latency threshold must be nonnegative");
  if (!windowsMs.length || windowsMs.some(ms => !Number.isFinite(ms) || ms <= 0)) throw new Error("provide positive SLO windows");
}

/** Count latency samples above the threshold as bad events for the SLO objective. */
export function calculateLatencySloBurn(entries: LogEntry[], targetPercent: number, thresholdMs: number,
  windowsMs: number[]): LatencySloWindow[] {
  validateLatencySlo(targetPercent, thresholdMs, windowsMs);
  const timed = entries.filter(entry => entry.timestamp !== null);
  const end = timed.reduce((max, entry) => Math.max(max, entry.timestamp!.getTime()), -Infinity);
  if (!Number.isFinite(end)) throw new Error("latency SLO burn rate needs timestamped entries");
  const allowedErrorRate = (100 - targetPercent) / 100;
  return windowsMs.map(windowMs => {
    const durations = timed.filter(entry => entry.timestamp!.getTime() >= end - windowMs)
      .flatMap(entry => extractStreamDurations(entry).slice(0, 1));
    const bad = durations.filter(duration => duration > thresholdMs).length;
    const observedLatencyErrorRate = durations.length ? bad / durations.length : 0;
    const burnRate = observedLatencyErrorRate / allowedErrorRate;
    const sorted = [...durations].sort((a, b) => a - b);
    const p95Ms = sorted.length ? sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)]! : null;
    return { windowMs, start: new Date(end - windowMs).toISOString(), end: new Date(end).toISOString(),
      total: durations.length, bad, observedLatencyErrorRate, allowedErrorRate, burnRate, p95Ms,
      status: burnRate >= 14.4 ? "page" : burnRate >= 6 ? "alert" : "ok" };
  });
}

/** Two-pass bounded-memory latency SLO evaluation. */
export async function streamLatencySloBurn(paths: string[], targetPercent: number, thresholdMs: number,
  windowsMs: number[], matches?: (entry: LogEntry) => boolean, exclude?: string | string[]): Promise<LatencySloWindow[]> {
  assertReplayableSources(paths);
  validateLatencySlo(targetPercent, thresholdMs, windowsMs);
  let end: number | null = null;
  for await (const entry of streamEntries(paths, { matches, exclude }))
    if (entry.timestamp) end = Math.max(end ?? -Infinity, entry.timestamp.getTime());
  if (end === null) throw new Error("latency SLO burn rate needs timestamped entries");
  const counts = windowsMs.map(() => ({ total: 0, bad: 0, durations: new StreamingHistogram() }));
  for await (const entry of streamEntries(paths, { matches, exclude })) {
    if (!entry.timestamp) continue;
    const duration = extractStreamDurations(entry)[0];
    if (duration === undefined) continue;
    const time = entry.timestamp.getTime();
    for (let i = 0; i < windowsMs.length; i++) if (time >= end - windowsMs[i]! && time <= end) {
      const row = counts[i]!;
      row.total++; row.durations.add(duration);
      if (duration > thresholdMs) row.bad++;
    }
  }
  const allowedErrorRate = (100 - targetPercent) / 100;
  return windowsMs.map((windowMs, index) => {
    const row = counts[index]!;
    const observedLatencyErrorRate = row.total ? row.bad / row.total : 0;
    const burnRate = observedLatencyErrorRate / allowedErrorRate;
    return { windowMs, start: new Date(end! - windowMs).toISOString(), end: new Date(end!).toISOString(),
      total: row.total, bad: row.bad, observedLatencyErrorRate, allowedErrorRate, burnRate,
      p95Ms: row.durations.summary().p95,
      status: burnRate >= 14.4 ? "page" : burnRate >= 6 ? "alert" : "ok" };
  });
}

export function calculateSloBurn(entries: LogEntry[], targetPercent: number, windowsMs: number[]): SloWindow[] {
  if (!Number.isFinite(targetPercent) || targetPercent <= 0 || targetPercent >= 100)
    throw new Error("SLO target must be greater than 0 and less than 100");
  if (!windowsMs.length || windowsMs.some(ms => !Number.isFinite(ms) || ms <= 0))
    throw new Error("provide positive SLO windows");
  const timestamped = entries.filter(entry => entry.timestamp !== null);
  const end = timestamped.reduce((max, entry) => Math.max(max, entry.timestamp!.getTime()), -Infinity);
  if (!Number.isFinite(end)) throw new Error("SLO burn rate needs timestamped entries");
  const allowedErrorRate = (100 - targetPercent) / 100;
  return windowsMs.map(windowMs => {
    const start = end - windowMs;
    const rows = timestamped.filter(entry => entry.timestamp!.getTime() >= start && entry.timestamp!.getTime() <= end);
    const bad = rows.filter(entry => entry.level === "ERROR").length;
    const observedErrorRate = rows.length ? bad / rows.length : 0;
    const burnRate = observedErrorRate / allowedErrorRate;
    return { windowMs, start: new Date(start).toISOString(), end: new Date(end).toISOString(), total: rows.length, bad,
      observedErrorRate, allowedErrorRate, burnRate, status: burnRate >= 14.4 ? "page" : burnRate >= 6 ? "alert" : "ok" };
  });
}

/** Two-pass streaming equivalent of calculateSloBurn with O(window count) memory. */
export async function streamSloBurn(paths: string[], targetPercent: number, windowsMs: number[],
  matches?: (entry: LogEntry) => boolean, exclude?: string | string[]): Promise<SloWindow[]> {
  assertReplayableSources(paths);
  if (!Number.isFinite(targetPercent) || targetPercent <= 0 || targetPercent >= 100)
    throw new Error("SLO target must be greater than 0 and less than 100");
  if (!windowsMs.length || windowsMs.some(ms => !Number.isFinite(ms) || ms <= 0))
    throw new Error("provide positive SLO windows");
  let end: number | null = null;
  for await (const entry of streamEntries(paths, { matches, exclude }))
    if (entry.timestamp) end = Math.max(end ?? -Infinity, entry.timestamp.getTime());
  if (end === null) throw new Error("SLO burn rate needs timestamped entries");
  const counts = windowsMs.map(() => ({ total: 0, bad: 0 }));
  for await (const entry of streamEntries(paths, { matches, exclude })) {
    if (!entry.timestamp) continue;
    const time = entry.timestamp.getTime();
    for (let i = 0; i < windowsMs.length; i++) if (time >= end - windowsMs[i]! && time <= end) {
      counts[i]!.total++;
      if (entry.level === "ERROR") counts[i]!.bad++;
    }
  }
  const allowedErrorRate = (100 - targetPercent) / 100;
  return windowsMs.map((windowMs, index) => {
    const { total, bad } = counts[index]!;
    const observedErrorRate = total ? bad / total : 0;
    const burnRate = observedErrorRate / allowedErrorRate;
    return { windowMs, start: new Date(end! - windowMs).toISOString(), end: new Date(end!).toISOString(), total, bad,
      observedErrorRate, allowedErrorRate, burnRate, status: burnRate >= 14.4 ? "page" : burnRate >= 6 ? "alert" : "ok" };
  });
}
