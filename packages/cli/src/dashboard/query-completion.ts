import type { FieldValue } from "./fields.js";

/** Suggest a replacement for the last word in a structured filter. */
export function completeQuery(input: string, fields: FieldValue[]): string[] {
  const match = /(?:^|\s|\()([^\s()]*)$/.exec(input);
  if (!match) return [];
  const prefix = match[1] ?? "";
  const before = input.slice(0, input.length - prefix.length);
  if (/(?:=|!=|>=|<=|>|<|\bcontains|\bin)\s*\S+\s+$/i.test(input))
    return ["AND", "OR"].map(op => input + op);
  const operatorContext = /(?:^|\s|\()([\w.]+)\s+$/.exec(input);
  if (operatorContext && !["and", "or", "not", "exists"].includes(operatorContext[1]!.toLowerCase()))
    return ["=", "!=", ">", ">=", "<", "<=", "contains", "exists", "in"].map(op => input + op);
  const valueContext = /([\w.]+)\s*(?:=|==|!=|contains|in)\s*$/i.exec(before);
  const candidates = valueContext
    ? valueContext[1] === "level" ? ["error", "warn", "info", "debug", "unknown"]
      : fields.filter(f => f.field === valueContext[1] || `metadata.${f.field}` === valueContext[1]).map(f => f.value)
    : ["level", "message", "source", "timestamp", "line", "unparsed", "raw", "AND", "OR", "NOT",
      "=", "!=", ">", ">=", "<", "<=", "contains", "exists", "in", ...fields.map(f => f.field)];
  return [...new Set(candidates)].filter(word => word.toLowerCase().startsWith(prefix.toLowerCase()))
    .slice(0, 8).map(word => before + word);
}
