import type { LogEntry } from "../types.js";

export interface SchemaField { path: string; present: number; missing: number; types: Record<string, number> }
export interface SchemaSummary { entries: number; fields: SchemaField[] }

/** Paths use JSON Pointer escaping. Arrays are treated as a single field. */
export function summarizeSchema(entries: LogEntry[]): SchemaSummary {
  const fields = new Map<string, { present: number; types: Record<string, number> }>();
  const escape = (key: string) => key.replace(/~/g, "~0").replace(/\//g, "~1");
  function visit(value: unknown, path: string, depth: number) {
    if (depth > 5 || value === undefined) return;
    const type = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
    let field = fields.get(path);
    if (!field) { field = { present: 0, types: {} }; fields.set(path, field); }
    field.present++;
    field.types[type] = (field.types[type] ?? 0) + 1;
    if (type === "object") for (const [key, child] of Object.entries(value as Record<string, unknown>))
      visit(child, path + "/" + escape(key), depth + 1);
  }
  for (const entry of entries) if (entry.metadata)
    for (const [key, value] of Object.entries(entry.metadata)) visit(value, "/" + escape(key), 1);
  return { entries: entries.length, fields: [...fields].sort(([a], [b]) => a.localeCompare(b))
    .map(([path, field]) => ({ path, ...field, missing: entries.length - field.present })) };
}

export function compareSchemas(before: SchemaSummary, after: SchemaSummary) {
  const old = new Map(before.fields.map(f => [f.path, f]));
  const next = new Map(after.fields.map(f => [f.path, f]));
  const added = after.fields.filter(f => !old.has(f.path));
  const removed = before.fields.filter(f => !next.has(f.path));
  const changed = after.fields.flatMap(f => {
    const prior = old.get(f.path);
    if (!prior) return [];
    const typesChanged = Object.keys(prior.types).sort().join(",") !== Object.keys(f.types).sort().join(",");
    const missingRate = (x: SchemaField, total: number) => total ? x.missing / total : 0;
    const missingRateChanged = Math.abs(missingRate(prior, before.entries) - missingRate(f, after.entries)) > 1e-9;
    return typesChanged || missingRateChanged ? [{ path: f.path, before: prior, after: f, typesChanged, missingRateChanged }] : [];
  });
  return { added, removed, changed };
}

export type SchemaGateRule = "any" | "breaking" | "added" | "removed" | "type-change" | "missing-rate";

/** Return human-readable schema changes that violate the selected CI gate. */
export function schemaGateViolations(
  changes: ReturnType<typeof compareSchemas>,
  rules: SchemaGateRule[],
): string[] {
  const selected = new Set(rules);
  if (selected.has("any")) {
    selected.add("added");
    selected.add("removed");
    selected.add("type-change");
    selected.add("missing-rate");
  }
  if (selected.has("breaking")) {
    selected.add("removed");
    selected.add("type-change");
  }

  const violations: string[] = [];
  if (selected.has("added")) violations.push(...changes.added.map((field) => `added field ${field.path}`));
  if (selected.has("removed")) violations.push(...changes.removed.map((field) => `removed field ${field.path}`));
  for (const field of changes.changed) {
    if (selected.has("type-change") && field.typesChanged) violations.push(`changed types for ${field.path}`);
    if (selected.has("missing-rate") && field.missingRateChanged) violations.push(`changed missing rate for ${field.path}`);
  }
  return violations;
}

/** Validate required and forbidden JSON Pointer paths in one schema snapshot. */
export function schemaPolicyViolations(
  schema: SchemaSummary,
  policy: { required?: string[]; forbidden?: string[] } = {},
): string[] {
  const paths = new Set(schema.fields.map((field) => field.path));
  return [
    ...(policy.required ?? []).filter((path) => !paths.has(path)).map((path) => `missing required field ${path}`),
    ...(policy.forbidden ?? []).filter((path) => paths.has(path)).map((path) => `present forbidden field ${path}`),
  ];
}
