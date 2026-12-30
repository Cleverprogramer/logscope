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
    return { traceId, spans: [...nodes.values()].length, roots };
  });
}
