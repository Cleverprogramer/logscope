import type { LogEntry } from "../types.js";

export interface FieldValue { field: string; value: string; count: number }

/** Enumerate scalar metadata values, including nested JSON objects. */
export function fieldValues(entries: LogEntry[]): FieldValue[] {
  const counts = new Map<string, FieldValue>();
  function visit(value: unknown, path: string, depth: number) {
    if (depth > 5 || value === undefined) return;
    if (value !== null && typeof value === "object") {
      if (!Array.isArray(value)) for (const [key, child] of Object.entries(value)) visit(child, path ? `${path}.${key}` : key, depth + 1);
      return;
    }
    const text = JSON.stringify(value);
    const key = JSON.stringify([path, text]);
    const old = counts.get(key);
    if (old) old.count++;
    else counts.set(key, { field: path, value: text, count: 1 });
  }
  for (const entry of entries) if (entry.metadata) visit(entry.metadata, "", 0);
  return [...counts.values()].sort((a, b) => b.count - a.count || a.field.localeCompare(b.field) || a.value.localeCompare(b.value));
}

export function matchesField(entry: LogEntry, selected: FieldValue): boolean {
  let value: unknown = entry.metadata;
  for (const part of selected.field.split(".")) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, part)) return false;
    value = (value as Record<string, unknown>)[part];
  }
  return JSON.stringify(value) === selected.value;
}
