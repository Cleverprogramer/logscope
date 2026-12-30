import { detectFormat } from "../parser/detect.js";
import type { LogEntry } from "../types.js";
import { streamEntries } from "../stream.js";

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

/** Diagnose each source with bounded counters and capped format/example samples. */
export async function streamDiagnose(paths: string[], sampleLimit = 5, maxSources = 1_000,
  matches?: (entry: LogEntry) => boolean, exclude?: string | string[]): Promise<FileDiagnostics[]> {
  if (!Number.isSafeInteger(sampleLimit) || sampleLimit < 0 || sampleLimit > 100)
    throw new Error("samples must be between 0 and 100");
  if (!Number.isSafeInteger(maxSources) || maxSources < 1) throw new Error("max sources must be a positive integer");
  const sources = new Map<string, { entries: number; unparsed: number; samples: string[]; formatSamples: string[] }>();
  for await (const entry of streamEntries(paths, { matches, exclude })) {
    const source = entry.source ?? "<input>";
    let row = sources.get(source);
    if (!row) {
      if (sources.size >= maxSources) throw new Error(`diagnostic source limit exceeded --max-sources ${maxSources}`);
      row = { entries: 0, unparsed: 0, samples: [], formatSamples: [] };
      sources.set(source, row);
    }
    row.entries++;
    if (row.formatSamples.length < 100) row.formatSamples.push(entry.raw);
    if (entry.unparsed) {
      row.unparsed++;
      if (row.samples.length < sampleLimit) row.samples.push(entry.raw.slice(0, 500));
    }
  }
  return [...sources].map(([source, row]) => ({ source,
    format: detectFormat(row.formatSamples), entries: row.entries, unparsed: row.unparsed,
    unparsedPercent: row.entries ? row.unparsed / row.entries * 100 : 0, samples: row.samples }));
}
