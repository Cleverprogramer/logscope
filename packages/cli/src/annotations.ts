import { randomUUID } from "node:crypto";
import { readFile, writeFile, rename, rm } from "node:fs/promises";

export interface Annotation { id: string; time: string; label: string }

export function annotationTime(input: string): string {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/i.test(input))
    throw new Error("annotation time must be an ISO timestamp with a timezone");
  const date = new Date(input);
  if (!Number.isFinite(date.getTime())) throw new Error("invalid annotation time");
  return date.toISOString();
}

export async function readAnnotations(path: string, allowMissing = false): Promise<Annotation[]> {
  let text: string;
  try { text = await readFile(path, "utf8"); }
  catch (error) {
    if (allowMissing && (error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const value: unknown = JSON.parse(text);
  if (!Array.isArray(value)) throw new Error("invalid annotation file");
  const ids = new Set<string>();
  for (const item of value) {
    if (!item || typeof item.id !== "string" || !item.id || ids.has(item.id) ||
        typeof item.time !== "string" || typeof item.label !== "string" || !item.label.trim())
      throw new Error("invalid annotation file");
    annotationTime(item.time); ids.add(item.id);
  }
  return (value as Annotation[]).sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}

async function writeAnnotations(path: string, entries: Annotation[]) {
  const temp = path + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temp, JSON.stringify(entries, null, 2) + "\n", { flag: "wx" });
    await rename(temp, path);
  } finally { await rm(temp, { force: true }); }
}

export async function addAnnotation(path: string, time: string, label: string) {
  const normalized = annotationTime(time);
  if (!label.trim()) throw new Error("annotation label is required");
  const entries = await readAnnotations(path, true);
  const item = { id: randomUUID(), time: normalized, label: label.trim() };
  entries.push(item);
  entries.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  await writeAnnotations(path, entries);
  return item;
}

export async function removeAnnotation(path: string, id: string) {
  const entries = await readAnnotations(path);
  const remaining = entries.filter(a => a.id !== id);
  if (remaining.length === entries.length) throw new Error("annotation not found: " + id);
  await writeAnnotations(path, remaining);
}

export function annotationTrack(start: number, end: number, elapsed: number, annotations: Annotation[], width = 40) {
  if (end < start || width < 1) return "";
  const cells = Array<string>(width).fill("─");
  const position = (time: number) => end === start ? 0 : Math.min(width - 1, Math.max(0, Math.floor((time - start) / (end - start) * (width - 1))));
  for (const item of annotations) {
    const time = Date.parse(item.time);
    if (time >= start && time <= end) cells[position(time)] = "◆";
  }
  const cursor = position(start + elapsed);
  cells[cursor] = cells[cursor] === "◆" ? "◈" : "●";
  return cells.join("");
}
