import type { LogEntry } from "../types.js";
import { summarize } from "./latency.js";
import { buildSpanTraces, type SpanNode } from "./spans.js";

export function serviceFlows(entries: LogEntry[]) {
  const traces = buildSpanTraces(entries);
  const edges = new Map<string, { from: string; to: string; traces: Set<string>; durations: number[] }>();
  const visit = (traceId: string, parent: SpanNode | null, children: SpanNode[]) => {
    for (const child of children) {
      if (parent && parent.service !== child.service) {
        const key = `${parent.service}\0${child.service}`;
        const edge = edges.get(key) ?? { from: parent.service, to: child.service, traces: new Set<string>(), durations: [] };
        edge.traces.add(traceId);
        if (child.durationMs !== null) edge.durations.push(child.durationMs);
        edges.set(key, edge);
      }
      visit(traceId, child, child.children);
    }
  };
  for (const trace of traces) visit(trace.traceId, null, trace.roots);
  return [...edges.values()].map(edge => ({ from: edge.from, to: edge.to, requests: edge.traces.size,
    spans: edge.durations.length, latency: summarize(edge.durations) }))
    .sort((a, b) => b.requests - a.requests || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}
