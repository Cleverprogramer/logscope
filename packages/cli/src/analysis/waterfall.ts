import type { TraceGroup } from "./trace.js";

/** Plot event offsets on the elapsed-time axis of a request. */
export function renderWaterfall(group: TraceGroup, width = 32): string[] {
  const start = group.first?.getTime();
  const span = group.durationMs;
  if (start === undefined || span === null) return ["no timestamps for waterfall"];
  const size = Math.max(1, Math.floor(width));
  let previous: number | null = null;
  const position = (offset: number) => span > 0
    ? Math.min(size - 1, Math.max(0, Math.floor(offset / span * (size - 1)))) : 0;
  return group.entries.map(entry => {
    if (!entry.timestamp) return `   n/a  ${entry.message}`;
    const offset = Math.max(0, entry.timestamp.getTime() - start);
    const pos = position(offset);
    const from = previous === null ? pos : Math.min(pos, position(previous));
    const gap = previous === null ? "" : ` +${Math.max(0, offset - previous)}ms`;
    const bar = " ".repeat(from) + "─".repeat(pos - from) + "●" + " ".repeat(size - pos - 1);
    previous = offset;
    return `${String(offset).padStart(6)}ms ${bar}${gap} ${entry.level} ${entry.message}`;
  });
}
