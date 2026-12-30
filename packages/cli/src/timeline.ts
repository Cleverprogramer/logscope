import type { LogEntry } from "./types.js";

/** Sort timed entries chronologically. Untimed entries stay last in input order. */
export function sortTimeline(entries: LogEntry[], newestFirst = false): LogEntry[] {
  return [...entries].sort((a, b) => {
    const left = a.timestamp?.getTime();
    const right = b.timestamp?.getTime();
    if (left === undefined) return right === undefined ? 0 : 1;
    if (right === undefined) return -1;
    return newestFirst ? right - left : left - right;
  });
}
