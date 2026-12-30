/** Resolve a dotted path, preferring a literal key when both forms exist. */
export function fieldAt(value: unknown, path: string): unknown {
  if (!value || typeof value !== "object" || !path) return undefined;
  if (Object.hasOwn(value, path)) return (value as Record<string, unknown>)[path];
  let current: unknown = value;
  for (const part of path.split(".")) {
    if (!current || typeof current !== "object" || !Object.hasOwn(current, part)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}
