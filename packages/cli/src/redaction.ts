import type { LogEntry } from "./types.js";

const SECRET_KEY = /(password|passwd|secret|token|api[_-]?key|authorization|credential)/i;
const VALUE_PATTERNS: Array<[RegExp, string]> = [
  [/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]"],
  [/\b((?:password|passwd|secret|token|api[_-]?key|authorization|credential)\s*[=:]\s*(?:Bearer\s+)?)(?:"[^"]*"|'[^']*'|[^\s,;&]+)/gi, "$1[REDACTED]"],
  [/\b(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, "$1[REDACTED]"],
];

export function redactText(input: string): string {
  return VALUE_PATTERNS.reduce((value, [pattern, replacement]) => value.replace(pattern, replacement), input);
}

function redactValue(value: unknown, key = ""): unknown {
  if (SECRET_KEY.test(key)) return "[REDACTED]";
  if (typeof value === "string") return redactText(value);
  if (Array.isArray(value)) return value.map(item => redactValue(item));
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value).map(([childKey, child]) => [childKey, redactValue(child, childKey)]));
  }
  return value;
}

/** Return safe-to-display copies; source entries remain unchanged for analysis. */
export function redactEntries(entries: LogEntry[]): LogEntry[] {
  return entries.map(entry => ({
    ...entry,
    raw: redactText(entry.raw),
    message: redactText(entry.message),
    metadata: entry.metadata ? redactValue(entry.metadata) as Record<string, unknown> : undefined,
  }));
}
