import { parseJsonLine } from "./json.js";
import { unknownEntry } from "./plain.js";
import type { LogEntry, ParseResult } from "../types.js";

export function isCsvPath(path: string): boolean {
  return /\.csv(?:\.\d+)?(?:\.(?:gz|gzip|zst|zstd))?$/i.test(path);
}

/** Parse CSV records, including quoted commas, escaped quotes and multiline values. */
export class CsvLogParser {
  private headers: string[] | null = null;
  private fields: string[] = [];
  private field = "";
  private quoted = false;
  private closed = false;
  private raw: string[] = [];
  private startLine = 0;

  push(line: string, lineNumber: number): LogEntry | null {
    if (!this.headers && !this.raw.length) line = line.replace(/^\uFEFF/, "");
    if (!this.raw.length && !line.trim()) return null;
    if (!this.raw.length) this.startLine = lineNumber;
    this.raw.push(line);
    for (let i = 0; i < line.length; i++) {
      const char = line[i]!;
      if (this.quoted) {
        if (char === '"' && line[i + 1] === '"') { this.field += '"'; i++; }
        else if (char === '"') { this.quoted = false; this.closed = true; }
        else this.field += char;
      } else if (char === ",") {
        this.fields.push(this.field); this.field = ""; this.closed = false;
      } else if (char === '"' && !this.field && !this.closed) this.quoted = true;
      else if (this.closed || char === '"') throw new Error(`invalid CSV at line ${lineNumber + 1}`);
      else this.field += char;
    }
    if (this.quoted) { this.field += "\n"; return null; }
    this.fields.push(this.field);
    const fields = this.fields, raw = this.raw.join("\n"), start = this.startLine;
    this.fields = []; this.field = ""; this.closed = false; this.raw = [];
    if (!this.headers) {
      const headers = fields.map((value, i) => (i === 0 ? value.replace(/^\uFEFF/, "") : value).trim());
      if (headers.some(h => !h) || new Set(headers).size !== headers.length ||
          !headers.some(h => ["message", "msg", "text"].includes(h))) throw new Error("CSV requires unique headers and a message, msg or text column");
      this.headers = headers;
      return null;
    }
    if (fields.length !== this.headers.length) throw new Error(`CSV column count mismatch at line ${start + 1}`);
    const record = Object.fromEntries(this.headers.map((key, i) => [key, fields[i]!]));
    const parsed = parseJsonLine(JSON.stringify(record));
    return parsed ? { ...parsed, raw, line: start } : unknownEntry(raw, start);
  }

  finish(): void {
    if (this.quoted) throw new Error(`unterminated CSV quote at line ${this.startLine + 1}`);
  }
}

export function parseCsvLog(content: string): ParseResult {
  const parser = new CsvLogParser(), entries: LogEntry[] = [];
  const lines = content.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  for (const [line, text] of lines.entries()) {
    const entry = parser.push(text, line);
    if (entry) entries.push(entry);
  }
  parser.finish();
  return { entries, totalLines: entries.length, unparsedLines: entries.filter(e => e.unparsed).length };
}

/** Read complete physical lines while retaining a partial CSV record for live input. */
export function parseCsvPrefix(content: string): { result: ParseResult; parser: CsvLogParser } {
  const parser = new CsvLogParser(), entries: LogEntry[] = [];
  const lines = content.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  for (const [line, text] of lines.entries()) {
    const entry = parser.push(text, line);
    if (entry) entries.push(entry);
  }
  return { parser, result: { entries, totalLines: entries.length, unparsedLines: entries.filter(e => e.unparsed).length } };
}
