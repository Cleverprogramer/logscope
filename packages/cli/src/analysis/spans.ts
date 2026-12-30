import type { LogEntry } from "../types.js";
import { fieldAt } from "./fields.js";

export interface SpanNode {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  name: string;
  service: string;
  start: string | null;
  durationMs: number | null;
  status: string | null;
  children: SpanNode[];
}

export interface CriticalPathSpan { spanId: string; name: string; service: string; durationMs: number | null; exclusiveMs: number | null }
export interface CriticalPath { durationMs: number | null; spans: CriticalPathSpan[]; complete: boolean }

/** Estimate the longest dependency path from inclusive span durations. */
export function findCriticalPath(roots: SpanNode[]): CriticalPath {
  type Candidate = CriticalPath & { knownDuration: number };
  function visit(node: SpanNode): Candidate | null {
    if (node.durationMs === null) return null;
    const childDurations = node.children.map(child => child.durationMs);
    if (childDurations.some(duration => duration === null)) return null;
    const childCandidates = node.children.map(visit).filter((candidate): candidate is Candidate => candidate !== null);
    if (node.children.length && childCandidates.length !== node.children.length) return null;
    const bestChild = childCandidates.sort((a, b) => b.knownDuration - a.knownDuration)[0];
    const exclusiveMs = Math.max(0, node.durationMs - childDurations.reduce<number>((sum, duration) => sum + (duration ?? 0), 0));
    const childPath = bestChild?.spans ?? [];
    const durationMs = exclusiveMs + (bestChild?.knownDuration ?? 0);
    return { durationMs, knownDuration: durationMs, complete: true,
      spans: [{ spanId: node.spanId, name: node.name, service: node.service, durationMs: node.durationMs, exclusiveMs }, ...childPath] };
  }
  const candidates = roots.map(visit).filter((candidate): candidate is Candidate => candidate !== null)
    .sort((a, b) => b.knownDuration - a.knownDuration);
  if (candidates.length) {
    const best = candidates[0]!;
    return { durationMs: best.durationMs, complete: true, spans: best.spans };
  }
  const fallback = roots[0];
  return { durationMs: null, complete: false, spans: fallback
    ? [{ spanId: fallback.spanId, name: fallback.name, service: fallback.service, durationMs: fallback.durationMs, exclusiveMs: null }]
    : [] };
}

function text(value: unknown): string | null { return typeof value === "string" && value.trim() ? value.trim() : null; }
function number(value: unknown): number | null { return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null; }

export function buildSpanTraces(entries: LogEntry[], traceFilter?: string) {
  const traces = new Map<string, Map<string, SpanNode>>();
  for (const entry of entries) {
    const traceId = text(fieldAt(entry.metadata, "trace_id") ?? fieldAt(entry.metadata, "traceId"));
    const spanId = text(fieldAt(entry.metadata, "span_id") ?? fieldAt(entry.metadata, "spanId"));
    if (!traceId || !spanId || (traceFilter && traceId !== traceFilter)) continue;
    const parentSpanId = text(fieldAt(entry.metadata, "parent_span_id") ?? fieldAt(entry.metadata, "parentSpanId"));
    const durationMs = number(fieldAt(entry.metadata, "duration_ms") ?? fieldAt(entry.metadata, "durationMs"));
    const end = text(fieldAt(entry.metadata, "end_time") ?? fieldAt(entry.metadata, "endTime"));
    const startText = text(fieldAt(entry.metadata, "start_time") ?? fieldAt(entry.metadata, "startTime")) ?? entry.timestamp?.toISOString() ?? null;
    const start = startText ? Date.parse(startText) : NaN;
    const parsedEnd = end ? Date.parse(end) : NaN;
    const elapsed = Number.isFinite(start) && Number.isFinite(parsedEnd) && parsedEnd >= start ? parsedEnd - start : null;
    const nodes = traces.get(traceId) ?? new Map<string, SpanNode>();
    const existing = nodes.get(spanId);
    if (existing) {
      if (existing.durationMs === null) existing.durationMs = durationMs ?? elapsed;
      continue;
    }
    const node: SpanNode = { traceId, spanId, parentSpanId, name: text(fieldAt(entry.metadata, "name")) ?? (entry.message || "span"),
      service: text(fieldAt(entry.metadata, "service.name") ?? fieldAt(entry.metadata, "service")) ?? "unknown",
      start: startText, durationMs: durationMs ?? elapsed,
      status: text(fieldAt(entry.metadata, "status_code") ?? fieldAt(entry.metadata, "status")), children: [] };
    nodes.set(spanId, node); traces.set(traceId, nodes);
  }
  return [...traces].sort(([a], [b]) => a.localeCompare(b)).map(([traceId, nodes]) => {
    const roots: SpanNode[] = [];
    for (const node of nodes.values()) {
      const parent = node.parentSpanId ? nodes.get(node.parentSpanId) : undefined;
      if (parent && parent !== node) parent.children.push(node); else roots.push(node);
    }
    const sort = (items: SpanNode[]) => { items.sort((a, b) => (a.start ?? "").localeCompare(b.start ?? "") || a.spanId.localeCompare(b.spanId)); items.forEach(item => sort(item.children)); };
    sort(roots);
    return { traceId, spans: [...nodes.values()].length, roots, criticalPath: findCriticalPath(roots) };
  });
}
