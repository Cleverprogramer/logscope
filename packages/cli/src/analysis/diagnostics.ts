import { detectFormat } from "../parser/detect.js";
import type { LogEntry } from "../types.js";

export interface FileDiagnostics {
  source: string;
  format: "plain" | "json";
  entries: number;
  unparsed: number;
  unparsedPercent: number;
  samples: string[];
}

export function diagnoseEntries(entries: LogEntry[], sampleLimit = 5): FileDiagnostics[] {
  const sources = new Map<string, LogEntry[]>();
  for (const entry of entries) {
    const source = entry.source ?? "<input>";
    const rows = sources.get(source);
    if (rows) rows.push(entry);
    else sources.set(source, [entry]);
  }
  return [...sources].map(([source, rows]) => {
    const unparsed = rows.filter(entry => entry.unparsed);
    return {
      source,
      format: detectFormat(rows.map(entry => entry.raw)),
      entries: rows.length,
      unparsed: unparsed.length,
      unparsedPercent: rows.length ? unparsed.length / rows.length * 100 : 0,
      samples: unparsed.slice(0, sampleLimit).map(entry => entry.raw.slice(0, 500)),
    };
  });
}
