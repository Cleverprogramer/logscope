import type { LogEntry } from "../types.js";
import { fieldAt } from "./fields.js";
import { StreamingHistogram } from "../stream.js";

export interface SequencePair {
  before: LogEntry;
  after: LogEntry;
  delayMs: number;
}

export interface SequenceCorrelation {
  beforeCount: number;
  correlatedCount: number;
  rate: number;
  pairs: SequencePair[];
  pairsTruncated: boolean;
  delaySummary: { count: number; p50: number | null; p95: number | null; p99: number | null; max: number | null };
  delayPercentilesApproximate: true;
}

/**
 * Measure how often an entry matching `before` is followed by an entry
 * matching `after` within `windowMs`. Entries without timestamps are ignored
 * because a time-bounded relationship cannot be established safely.
 */
export function correlateSequence(
  entries: LogEntry[],
  before: RegExp,
  after: RegExp,
  windowMs: number,
  keyField?: string,
  maxPairs = 10_000,
): SequenceCorrelation {
  if (!Number.isSafeInteger(maxPairs) || maxPairs < 1) throw new Error("max pairs must be a positive integer");
  if (windowMs <= 0) return { beforeCount: 0, correlatedCount: 0, rate: 0, pairs: [], pairsTruncated: false,
    delaySummary: new StreamingHistogram().summary(), delayPercentilesApproximate: true };
  const timestamped = entries.map((entry, index) => ({ entry, index })).filter(row => row.entry.timestamp)
    .sort((a, b) => a.entry.timestamp!.getTime() - b.entry.timestamp!.getTime() || a.index - b.index)
    .map((row, order) => ({ ...row, order }));
  const afterRows = timestamped.flatMap(row => after.test(`${row.entry.level} ${row.entry.message}`)
    ? [{ time: row.entry.timestamp!.getTime(), order: row.order, entry: row.entry, key: keyField ? fieldAt(row.entry.metadata, keyField) : undefined }]
    : []);
  const afterByKey = new Map<unknown, typeof afterRows>();
  if (keyField) {
    for (const row of afterRows) {
      if (row.key === undefined || row.key === null) continue;
      const list = afterByKey.get(row.key);
      if (list) list.push(row); else afterByKey.set(row.key, [row]);
    }
  }
  const pairs: SequencePair[] = [];
  const delays = new StreamingHistogram();
  let beforeCount = 0, correlatedCount = 0;

  for (const sourceRow of timestamped) {
    const source = sourceRow.entry;
    const sourceText = `${source.level} ${source.message}`;
    if (!before.test(sourceText)) continue;
    const sourceKey = keyField ? fieldAt(source.metadata, keyField) : undefined;
    if (keyField && (sourceKey === undefined || sourceKey === null)) continue;
    beforeCount++;
    const sourceTime = source.timestamp!.getTime();
    const candidates = keyField ? afterByKey.get(sourceKey) ?? [] : afterRows;
    let low = 0, high = candidates.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (candidates[middle]!.time < sourceTime) low = middle + 1; else high = middle;
    }
    let match: (typeof afterRows)[number] | undefined;
    for (let i = low; i < candidates.length; i++) {
      const candidate = candidates[i]!;
      if (candidate.time - sourceTime > windowMs) break;
      if (candidate.order > sourceRow.order) { match = candidate; break; }
    }
    if (match) {
      const delayMs = match.time - sourceTime;
      correlatedCount++;
      delays.add(delayMs);
      if (pairs.length < maxPairs) pairs.push({ before: source, after: match.entry, delayMs });
    }
  }

  return {
    beforeCount,
    correlatedCount,
    rate: beforeCount === 0 ? 0 : correlatedCount / beforeCount,
    pairs,
    pairsTruncated: correlatedCount > pairs.length,
    delaySummary: delays.summary(), delayPercentilesApproximate: true,
  };
}
