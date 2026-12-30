import type { LogEntry } from "../types.js";
import { fieldAt } from "./fields.js";
import { detectSpikes, detectSpikesFromBuckets, type Spike } from "./anomalies.js";
import { streamEntries } from "../stream.js";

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

export async function streamDetectServiceSpikes(paths: string[], bucketMs: number, sensitivity = 3,
  field?: string, level: LogEntry["level"] = "ERROR", maxBuckets = 100_000,
  matches?: (entry: LogEntry) => boolean, exclude?: string | string[]): Promise<ServiceSpike[]> {
  if (!Number.isFinite(bucketMs) || bucketMs <= 0) throw new Error("bucket width must be positive");
  if (!Number.isFinite(sensitivity) || sensitivity <= 0) throw new Error("sensitivity must be positive");
  if (!Number.isSafeInteger(maxBuckets) || maxBuckets < 4) throw new Error("max buckets must be at least 4");
  const groups = new Map<string, Map<number, number>>();
  let bucketCount = 0;
  for await (const entry of streamEntries(paths, { matches, exclude })) {
    if (entry.level !== level || !entry.timestamp) continue;
    const keys = field ? [field] : ["service.name", "service", "app", "application"];
    let service = "unknown";
    for (const key of keys) {
      const value = fieldAt(entry.metadata, key);
      if (typeof value === "string" && value.trim()) { service = value.trim(); break; }
    }
    let buckets = groups.get(service);
    if (!buckets) { buckets = new Map(); groups.set(service, buckets); }
    const index = Math.floor(entry.timestamp.getTime() / bucketMs);
    if (!buckets.has(index)) {
      if (bucketCount >= maxBuckets) throw new Error(`stream anomaly bucket limit exceeded (${maxBuckets}); use a wider --bucket or increase --max-buckets`);
      bucketCount++;
    }
    buckets.set(index, (buckets.get(index) ?? 0) + 1);
  }
  return [...groups].map(([service, buckets]) => {
    const indexes = [...buckets.keys()];
    const min = Math.min(...indexes), max = Math.max(...indexes);
    const counts = Array.from({ length: max - min + 1 }, (_, offset) => buckets.get(min + offset) ?? 0);
    return { service, events: indexes.reduce((sum, index) => sum + buckets.get(index)!, 0),
      spikes: detectSpikesFromBuckets(counts, min * bucketMs, bucketMs, sensitivity) };
  }).filter(row => row.spikes.length > 0).sort((a, b) => b.events - a.events || a.service.localeCompare(b.service));
}
