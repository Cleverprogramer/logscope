import type { LogEntry } from "../types.js";
import { fieldAt } from "./fields.js";
import { detectSpikes, type Spike } from "./anomalies.js";

export interface ServiceSpike { service: string; spikes: Spike[]; events: number }

export function detectServiceSpikes(entries: LogEntry[], bucketMs: number, sensitivity = 3, field?: string,
  level: LogEntry["level"] = "ERROR"): ServiceSpike[] {
  const groups = new Map<string, number[]>();
  for (const entry of entries) {
    if (entry.level !== level || !entry.timestamp) continue;
    const keys = field ? [field] : ["service.name", "service", "app", "application"];
    let service = "unknown";
    for (const key of keys) {
      const value = fieldAt(entry.metadata, key);
      if (typeof value === "string" && value.trim()) { service = value.trim(); break; }
    }
    const times = groups.get(service);
    if (times) times.push(entry.timestamp.getTime()); else groups.set(service, [entry.timestamp.getTime()]);
  }
  return [...groups].map(([service, timestamps]) => ({ service, events: timestamps.length,
    spikes: detectSpikes(timestamps, bucketMs, sensitivity) }))
    .filter(row => row.spikes.length > 0)
    .sort((a, b) => b.events - a.events || a.service.localeCompare(b.service));
}
