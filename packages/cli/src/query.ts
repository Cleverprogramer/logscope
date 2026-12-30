import { fieldAt } from "./analysis/fields.js";
import type { LogEntry } from "./types.js";

type Token = { kind: "word" | "string" | "operator" | "open" | "close" | "comma"; value: string };

function tokenize(query: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < query.length) {
    if (/\s/.test(query[i]!)) { i++; continue; }
    const char = query[i]!;
    if (char === "(") { tokens.push({ kind: "open", value: char }); i++; continue; }
    if (char === ")") { tokens.push({ kind: "close", value: char }); i++; continue; }
    if (char === ",") { tokens.push({ kind: "comma", value: char }); i++; continue; }
    if (char === '"' || char === "'") {
      const quote = char;
      let value = "";
      i++;
      while (i < query.length && query[i] !== quote) {
        if (query[i] === "\\" && i + 1 < query.length) {
          i++;
          const escaped = query[i]!;
          value += escaped === "n" ? "\n" : escaped === "t" ? "\t" : escaped;
        } else value += query[i]!;
        i++;
      }
      if (query[i] !== quote) throw new Error("unterminated quoted value in --where");
      i++;
      tokens.push({ kind: "string", value });
      continue;
    }
    const two = query.slice(i, i + 2);
    if (["==", "!=", ">=", "<=", "=~"].includes(two)) {
      tokens.push({ kind: "operator", value: two }); i += 2; continue;
    }
    if ("=><".includes(char)) { tokens.push({ kind: "operator", value: char }); i++; continue; }
    const start = i;
    while (i < query.length && !/\s|[(),=<>!]/.test(query[i]!)) i++;
    if (start === i) throw new Error("invalid token in --where near " + query.slice(i, i + 12));
    tokens.push({ kind: "word", value: query.slice(start, i) });
  }
  return tokens;
}

function literal(token: Token): unknown {
  if (token.kind === "string") return token.value;
  if (token.kind !== "word") throw new Error("expected value in --where");
  if (token.value === "true") return true;
  if (token.value === "false") return false;
  if (token.value === "null") return null;
  if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(token.value)) return Number(token.value);
  return token.value;
}

function valueAt(entry: LogEntry, path: string): unknown {
  if (path === "level") return entry.level.toLowerCase();
  if (path === "message") return entry.message;
  if (path === "raw") return entry.raw;
  if (path === "source") return entry.source;
  if (path === "line") return entry.line + 1;
  if (path === "timestamp") return entry.timestamp?.getTime();
  if (path === "unparsed") return entry.unparsed;
  return fieldAt(entry.metadata, path.startsWith("metadata.") ? path.slice(9) : path);
}

function compare(actual: unknown, operator: string, expected: unknown): boolean {
  if (actual === undefined) return false;
  if (operator === "=~") {
    try { return new RegExp(String(expected), "i").test(String(actual)); }
    catch (error) { throw new Error("invalid --where regex: " + (error instanceof Error ? error.message : error)); }
  }
  if (operator === "contains" || operator === "not contains") {
    if (actual === undefined || actual === null) return false;
    const contains = typeof actual === "string"
      ? actual.toLowerCase().includes(String(expected).toLowerCase())
      : Array.isArray(actual) && actual.some(value => compare(value, "=", expected));
    return operator === "contains" ? contains : !contains;
  }
  if (operator === "=" || operator === "==") {
    if (typeof actual === "string" && typeof expected === "string") return actual.toLowerCase() === expected.toLowerCase();
    return actual === expected;
  }
  if (operator === "!=") {
    if (typeof actual === "string" && typeof expected === "string") return actual.toLowerCase() !== expected.toLowerCase();
    return actual !== expected;
  }
  const left = typeof actual === "number" ? actual : String(actual).toLowerCase();
  const right = typeof expected === "number" ? expected : String(expected).toLowerCase();
  const order = typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right));
  if (operator === ">") return order > 0;
  if (operator === ">=") return order >= 0;
  if (operator === "<") return order < 0;
  return order <= 0;
}

export function compileQuery(query: string): (entry: LogEntry) => boolean {
  const tokens = tokenize(query);
  if (!tokens.length) throw new Error("--where query must not be empty");
  let position = 0;
  const peek = () => tokens[position];
  const consume = () => tokens[position++];
  function primary(): (entry: LogEntry) => boolean {
    if (peek()?.kind === "open") {
      consume();
      const predicate = disjunction();
      if (peek()?.kind !== "close") throw new Error("missing ) in --where");
      consume();
      return predicate;
    }
    const field = consume();
    if (!field || field.kind !== "word") throw new Error("expected field name in --where");
    const operator = consume();
    if (operator?.kind === "word") {
      let name = operator.value.toLowerCase();
      if (name === "exists") return entry => valueAt(entry, field.value) !== undefined;
      if (name === "not") {
        const next = consume();
        if (next?.kind !== "word" || !["in", "contains"].includes(next.value.toLowerCase()))
          throw new Error("expected in or contains after not in --where");
        name = "not " + next.value.toLowerCase();
      }
      if (name === "contains" || name === "not contains") {
        const value = consume();
        if (!value || (value.kind !== "word" && value.kind !== "string")) throw new Error("expected value after " + name);
        const expected = literal(value);
        return entry => compare(valueAt(entry, field.value), name, expected);
      }
      if (name === "in" || name === "not in") {
        if (peek()?.kind !== "open") throw new Error("expected a parenthesized value list after " + name);
        consume();
        const values: unknown[] = [];
        while (peek() && peek()?.kind !== "close") {
          const value = consume()!;
          values.push(literal(value));
          if (peek()?.kind === "comma") consume();
          else if (peek()?.kind !== "close") throw new Error("expected comma or ) in --where value list");
        }
        if (peek()?.kind !== "close") throw new Error("missing ) in --where value list");
        consume();
        if (!values.length) throw new Error("--where in list must not be empty");
        return entry => {
          const actual = valueAt(entry, field.value);
          if (actual === undefined) return false;
          const found = values.some(expected => compare(actual, "=", expected));
          return name === "in" ? found : !found;
        };
      }
      throw new Error("unknown operator " + operator.value + " in --where");
    }
    if (!operator || operator.kind !== "operator") throw new Error("expected comparison after " + field.value);
    const value = consume();
    if (!value) throw new Error("expected value after " + operator.value);
    const expected = literal(value);
    if (operator.value === "=~") {
      try { new RegExp(String(expected), "i"); }
      catch (error) { throw new Error("invalid --where regex: " + (error instanceof Error ? error.message : error)); }
    }
    return entry => compare(valueAt(entry, field.value), operator.value, expected);
  }
  function negation(): (entry: LogEntry) => boolean {
    if (peek()?.kind === "word" && peek()!.value.toLowerCase() === "not") {
      consume(); const inner = negation(); return entry => !inner(entry);
    }
    return primary();
  }
  function conjunction(): (entry: LogEntry) => boolean {
    let predicate = negation();
    while (peek()?.kind === "word" && peek()!.value.toLowerCase() === "and") {
      consume(); const left = predicate, right = negation(); predicate = entry => left(entry) && right(entry);
    }
    return predicate;
  }
  function disjunction(): (entry: LogEntry) => boolean {
    let predicate = conjunction();
    while (peek()?.kind === "word" && peek()!.value.toLowerCase() === "or") {
      consume(); const left = predicate, right = conjunction(); predicate = entry => left(entry) || right(entry);
    }
    return predicate;
  }
  const predicate = disjunction();
  if (position !== tokens.length) throw new Error("unexpected token in --where: " + tokens[position]!.value);
  return predicate;
}
