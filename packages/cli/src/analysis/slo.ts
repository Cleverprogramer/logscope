import type { LogEntry } from "../types.js";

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
