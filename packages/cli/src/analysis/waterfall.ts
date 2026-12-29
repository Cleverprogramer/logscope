import type { TraceGroup } from "./trace.js";

/** Plot event offsets on the elapsed-time axis of a request. */
export function renderWaterfall(group: TraceGroup, width = 32): string[] {
  const start = group.first?.getTime();
  const span = group.durationMs;
  if (start === undefined || span === null) return ["no timestamps for waterfall"];
  const size = Math.max(1, Math.floor(width));
  return group.entries.map(entry => {
    if (!entry.timestamp) return `   n/a  ${entry.message}`;
    const offset = Math.max(0, entry.timestamp.getTime() - start);
    const pos = span > 0 ? Math.min(size - 1, Math.floor(offset / span * (size - 1))) : 0;
    const bar = " ".repeat(pos) + "●" + " ".repeat(size - pos - 1);
    return `${String(offset).padStart(6)}ms ${bar} ${entry.level} ${entry.message}`;
  });
}
