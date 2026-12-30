import type { LogEntry } from "../types.js";

/** Return entries whose level or message contains the query (case-insensitive). */
export function filterEntries(entries: LogEntry[], query: string): LogEntry[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return entries;
  return entries.filter((entry) => `${entry.level} ${entry.message}`.toLowerCase().includes(needle));
}

/** Split literal, case-insensitive matches for display without interpreting regex syntax. */
export function highlightMatches(text: string, query: string): Array<{ text: string; match: boolean }> {
  const needle = query.trim();
  if (!needle) return [{ text, match: false }];
  const pattern = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  const parts: Array<{ text: string; match: boolean }> = [];
  let offset = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index!;
    if (index > offset) parts.push({ text: text.slice(offset, index), match: false });
    parts.push({ text: match[0], match: true });
    offset = index + match[0].length;
  }
  if (offset < text.length) parts.push({ text: text.slice(offset), match: false });
  return parts.length ? parts : [{ text, match: false }];
}

/** Move between matching rows, wrapping at either end. */
export function nextMatchIndex(current: number, count: number, backwards = false): number {
  if (count <= 0) return 0;
  return ((current + (backwards ? -1 : 1)) % count + count) % count;
}
