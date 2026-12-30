import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import type { LogEntry } from "./types.js";

export const DEFAULT_BOOKMARKS_FILE = ".logscope-bookmarks.json";
export interface Bookmark { id: string; createdAt: string; entry: LogEntry }

export function sameBookmarkedEntry(a: LogEntry, b: LogEntry): boolean {
  return a.source === b.source && a.line === b.line && a.raw === b.raw &&
    (a.timestamp?.getTime() ?? null) === (b.timestamp?.getTime() ?? null);
}

export async function readBookmarks(path: string, allowMissing = false): Promise<Bookmark[]> {
  let text: string;
  try { text = await readFile(path, "utf8"); }
  catch (error) {
    if (allowMissing && (error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const value: unknown = JSON.parse(text);
  if (!Array.isArray(value)) throw new Error("invalid bookmarks file");
  const ids = new Set<string>();
  return value.map(item => {
    const e = item?.entry;
    if (!item || typeof item.id !== "string" || ids.has(item.id) || typeof item.createdAt !== "string" ||
        !e || !Number.isSafeInteger(e.line) || e.line < 0 || typeof e.raw !== "string" ||
        typeof e.message !== "string" || typeof e.unparsed !== "boolean" ||
        !["ERROR", "WARN", "INFO", "DEBUG", "UNKNOWN"].includes(e.level) ||
        (e.timestamp !== null && (typeof e.timestamp !== "string" || !Number.isFinite(Date.parse(e.timestamp)))))
      throw new Error("invalid bookmarks file");
    ids.add(item.id);
    return { ...item, entry: { ...e, timestamp: e.timestamp === null ? null : new Date(e.timestamp) } } as Bookmark;
  });
}

async function writeBookmarks(path: string, bookmarks: Bookmark[]) {
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(bookmarks, null, 2) + "\n", { flag: "wx" });
    await rename(temp, path);
  } finally { await rm(temp, { force: true }); }
}

export async function toggleBookmark(path: string, entry: LogEntry): Promise<Bookmark[]> {
  const bookmarks = await readBookmarks(path, true);
  const index = bookmarks.findIndex(b => sameBookmarkedEntry(b.entry, entry));
  if (index >= 0) bookmarks.splice(index, 1);
  else bookmarks.push({ id: randomUUID(), createdAt: new Date().toISOString(), entry });
  await writeBookmarks(path, bookmarks);
  return bookmarks;
}

export async function removeBookmark(path: string, id: string): Promise<void> {
  const bookmarks = await readBookmarks(path);
  const kept = bookmarks.filter(b => b.id !== id);
  if (kept.length === bookmarks.length) throw new Error("unknown bookmark: " + id);
  await writeBookmarks(path, kept);
}
