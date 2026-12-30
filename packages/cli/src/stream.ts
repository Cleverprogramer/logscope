import { parseLog, isContinuation } from "./parser/index.js";
import { unknownEntry } from "./parser/plain.js";
import { CsvLogParser, isCsvPath } from "./parser/csv.js";
import { messageSignature } from "./grouping/index.js";
import type { LogEntry, LogLevel } from "./types.js";
import { fieldAt } from "./analysis/fields.js";
import { expandPaths, excludePaths } from "./reader.js";

export interface StreamEntriesOptions {
  formatTemplate?: string;
  matches?: (entry: LogEntry) => boolean;
  exclude?: string | string[];
}

async function* parsedRecords(path: string, formatTemplate?: string): AsyncGenerator<{ entry: LogEntry; continuation: boolean }> {
  if (isCsvPath(path)) {
    const parser = new CsvLogParser();
    let line = 0;
    for await (const raw of streamLines(fileChunks(path))) {
      const entry = parser.push(raw, line++);
      if (entry) yield { entry, continuation: false };
    }
    parser.finish();
    return;
  }
  let line = 0, previousParsed = false;
  for await (const raw of streamLines(fileChunks(path))) {
    const entry = parseLog(raw, { startLine: line, formatTemplate }).entries[0] ?? unknownEntry(raw, line);
    line++;
    const continuation = entry.unparsed && previousParsed && isContinuation(raw);
    if (!continuation) previousParsed = !entry.unparsed;
    yield { entry, continuation };
  }
}

/** Guard analyses that reopen their inputs before a second pass. */
export function assertReplayableSources(paths: string[]): void {
  if (paths.includes("-")) {
    throw new Error("stdin cannot be replayed by this two-pass streaming command; use files or omit --stream");
  }
}

/** Iterate parsed entries without retaining the input file in memory. */
export async function* streamEntries(paths: string[], options: StreamEntriesOptions = {}): AsyncGenerator<LogEntry> {
  const expanded: string[] = [];
  for (const path of paths) expanded.push(...await expandPaths(path));
  const selected = excludePaths(expanded, options.exclude);
  if (selected.filter(path => path === "-").length > 1) throw new Error("stdin may only be read once");
  for (const path of selected) {
    for await (const { entry, continuation } of parsedRecords(path, options.formatTemplate)) {
      if (continuation) continue;
      const sourced = { ...entry, source: path };
      if (!options.matches || options.matches(sourced)) yield sourced;
    }
  }
}

/** Split UTF-8 input without retaining an arbitrarily long physical line. */
export async function* streamLines(chunks: AsyncIterable<Uint8Array>, maxChars = 65536): AsyncGenerator<string> {
  if (!Number.isSafeInteger(maxChars) || maxChars < 1) throw new Error("max line length must be positive");
  const decoder = new TextDecoder();
  let pending = "";
  let truncated = false;
  function add(part: string) {
    const room = maxChars - pending.length;
    pending += part.slice(0, room);
    if (part.length > room) truncated = true;
  }
  function finish() {
    const line = (pending.endsWith("\r") ? pending.slice(0, -1) : pending) + (truncated ? " [truncated]" : "");
    pending = ""; truncated = false;
    return line;
  }
  function split(text: string): string[] {
    const completed: string[] = [];
    let start = 0;
    for (let end = text.indexOf("\n"); end !== -1; end = text.indexOf("\n", start)) {
      add(text.slice(start, end)); completed.push(finish()); start = end + 1;
    }
    add(text.slice(start));
    return completed;
  }
  for await (const chunk of chunks) for (const line of split(decoder.decode(chunk, { stream: true }))) yield line;
  for (const line of split(decoder.decode())) yield line;
  if (pending.length || truncated) yield finish();
}

export async function* fileChunks(path: string): AsyncGenerator<Uint8Array> {
  if (/\.z(?:st|std)$/i.test(path)) {
    yield* zstdChunks(path);
    return;
  }
  const stream = path === "-" ? Bun.stdin.stream() : Bun.file(path).stream();
  const input = /\.(gz|gzip)$/i.test(path)
    ? stream.pipeThrough(new DecompressionStream("gzip")) : stream;
  for await (const chunk of input) yield chunk;
}

interface HeavyGroup { key: string; level: LogLevel; sample: string; count: number; error: number; index: number }

/** Space-saving counts with a bounded min heap. Counts are upper estimates. */
export class BoundedGroups {
  private heap: HeavyGroup[] = [];
  private byKey = new Map<string, HeavyGroup>();
  constructor(private capacity: number) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw new Error("group capacity must be positive");
  }
  private swap(a: number, b: number) {
    const left = this.heap[a]!, right = this.heap[b]!;
    this.heap[a] = right; right.index = a;
    this.heap[b] = left; left.index = b;
  }
  private down(index: number) {
    while (true) {
      let smallest = index;
      for (const child of [index * 2 + 1, index * 2 + 2])
        if (child < this.heap.length && this.heap[child]!.count < this.heap[smallest]!.count) smallest = child;
      if (smallest === index) return;
      this.swap(index, smallest); index = smallest;
    }
  }
  add(entry: LogEntry) {
    const signature = messageSignature(entry.message).slice(0, 512);
    if (!signature) return;
    const key = entry.level + "::" + signature;
    const existing = this.byKey.get(key);
    if (existing) { existing.count++; this.down(existing.index); return; }
    const group: HeavyGroup = { key, level: entry.level, sample: entry.message.slice(0, 240), count: 1, error: 0, index: 0 };
    if (this.heap.length === this.capacity) {
      const oldest = this.heap[0]!;
      this.byKey.delete(oldest.key);
      group.count = oldest.count + 1; group.error = oldest.count;
      this.heap[0] = group; this.byKey.set(key, group); this.down(0);
    } else {
      group.index = this.heap.length; this.heap.push(group); this.byKey.set(key, group);
      let i = group.index;
      while (i > 0) {
        const parent = Math.floor((i - 1) / 2);
        if (this.heap[parent]!.count <= group.count) break;
        this.swap(i, parent); i = parent;
      }
    }
  }
  rows() {
    return [...this.heap].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
      .map(({ level, sample, count, error }) => ({ level, sample, count, error }));
  }
}

export async function scanLogs(paths: string[], capacity: number, formatTemplate?: string,
  matches: (entry: LogEntry) => boolean = () => true) {
  const groups = new BoundedGroups(capacity);
  const levels: Record<LogLevel, number> = { ERROR: 0, WARN: 0, INFO: 0, DEBUG: 0, UNKNOWN: 0 };
  let lines = 0, entries = 0, unparsed = 0;
  let first: number | null = null, last: number | null = null;
  if (paths.filter(p => p === "-").length > 1) throw new Error("stdin may only be read once");
  for (const path of paths) {
    for await (const { entry: parsed, continuation } of parsedRecords(path, formatTemplate)) {
      lines++;
      if (continuation) continue;
      if (!matches(parsed)) continue;
      entries++; levels[parsed.level]++;
      if (parsed.unparsed) unparsed++;
      if (parsed.timestamp) {
        const t = parsed.timestamp.getTime();
        first = Math.min(first ?? t, t); last = Math.max(last ?? t, t);
      }
      groups.add(parsed);
    }
  }
  return { lines, entries, unparsed, levels, first: first === null ? null : new Date(first).toISOString(),
    last: last === null ? null : new Date(last).toISOString(), groups: groups.rows() };
}

export interface StreamOptions {
  groups?: number;
  maxServices?: number;
  formatTemplate?: string;
  matches?: (entry: LogEntry) => boolean;
  includeServices?: boolean;
  serviceField?: string;
  serviceMap?: Record<string, string>;
  exclude?: string | string[];
}

export interface StreamSummary {
  totalLines: number;
  unparsedLines: number;
  levels: Record<LogLevel, number>;
  first: string | null;
  last: string | null;
  groups: Array<{ level: LogLevel; sample: string; count: number; error: number }>;
  durations: { count: number; p50: number | null; p95: number | null; p99: number | null; max: number | null };
  services: Array<{ service: string; lines: number; errors: number; errorRate: number | null;
    latency: { count: number; p50: number | null; p95: number | null; p99: number | null; max: number | null } }>;
}

export class StreamingHistogram {
  private bins = new Map<number, number>();
  private samples = 0;
  private maximum = 0;
  private readonly ratio = Math.log(1.01);
  add(value: number) {
    if (!Number.isFinite(value) || value < 0) return;
    const bin = value === 0 ? -Infinity : Math.floor(Math.log(value) / this.ratio);
    this.bins.set(bin, (this.bins.get(bin) ?? 0) + 1);
    this.samples++;
    this.maximum = Math.max(this.maximum, value);
  }
  percentile(p: number): number | null {
    if (!this.samples) return null;
    const wanted = Math.max(1, Math.ceil(this.samples * p / 100));
    let seen = 0;
    for (const [bin, count] of [...this.bins].sort((a, b) => a[0] - b[0])) {
      seen += count;
      if (seen >= wanted) return bin === -Infinity ? 0 : Math.exp((bin + 1) * this.ratio);
    }
    return this.maximum;
  }
  summary() {
    return { count: this.samples, p50: this.percentile(50), p95: this.percentile(95),
      p99: this.percentile(99), max: this.samples ? this.maximum : null };
  }
}

/** Streaming counts, message groups, and approximate latency percentiles. */
export async function streamSummary(paths: string[], options: StreamOptions = {}): Promise<StreamSummary> {
  const expanded: string[] = [];
  for (const path of paths) expanded.push(...await expandPaths(path));
  const selected = excludePaths(expanded, options.exclude);
  const capacity = options.groups ?? 100;
  const maxServices = options.maxServices ?? 10_000;
  if (!Number.isSafeInteger(maxServices) || maxServices < 1) throw new Error("maximum services must be a positive integer");
  const groups = new BoundedGroups(capacity);
  const levels: Record<LogLevel, number> = { ERROR: 0, WARN: 0, INFO: 0, DEBUG: 0, UNKNOWN: 0 };
  const histogram = new StreamingHistogram();
  const serviceRows = new Map<string, { lines: number; errors: number; latency: StreamingHistogram }>();
  const matches = options.matches ?? (() => true);
  let totalLines = 0, unparsedLines = 0, first: number | null = null, last: number | null = null;
  if (selected.filter(path => path === "-").length > 1) throw new Error("stdin may only be read once");
  for (const path of selected) {
    for await (const { entry, continuation } of parsedRecords(path, options.formatTemplate)) {
      totalLines++;
      if (continuation) continue;
      if (!matches(entry)) continue;
      levels[entry.level]++;
      if (entry.unparsed) unparsedLines++;
      if (entry.timestamp) {
        const time = entry.timestamp.getTime();
        first = Math.min(first ?? time, time);
        last = Math.max(last ?? time, time);
      }
      const durations = extractStreamDurations(entry);
      for (const duration of durations) histogram.add(duration);
      if (options.includeServices) {
        const path = options.serviceField;
        const candidate = path ? fieldAt(entry.metadata, path) :
          fieldAt(entry.metadata, "service.name") ?? fieldAt(entry.metadata, "service") ??
          fieldAt(entry.metadata, "app") ?? fieldAt(entry.metadata, "application");
        const source = typeof candidate === "string" && candidate.trim() ? candidate.trim() : "unknown";
        const service = options.serviceMap?.[source] ?? source;
        let row = serviceRows.get(service);
        if (!row) {
          if (serviceRows.size >= maxServices) throw new Error(`service cardinality exceeded --max-services ${maxServices}`);
          row = { lines: 0, errors: 0, latency: new StreamingHistogram() }; serviceRows.set(service, row);
        }
        row.lines++;
        if (entry.level === "ERROR") row.errors++;
        for (const duration of durations) row.latency.add(duration);
      }
      groups.add(entry);
    }
  }
  return {
    totalLines: Object.values(levels).reduce((sum, count) => sum + count, 0), unparsedLines, levels,
    first: first === null ? null : new Date(first).toISOString(),
    last: last === null ? null : new Date(last).toISOString(),
    groups: groups.rows(), durations: histogram.summary(),
    services: [...serviceRows].map(([service, row]) => ({ service, lines: row.lines, errors: row.errors,
      errorRate: row.lines ? row.errors / row.lines : null, latency: row.latency.summary() }))
      .sort((a, b) => b.lines - a.lines || a.service.localeCompare(b.service)),
  };
}

export function extractStreamDurations(entry: LogEntry): number[] {
  for (const key of ["duration_ms", "durationMs", "latency_ms", "latencyMs"]) {
    const value = fieldAt(entry.metadata, key);
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) return [value];
  }
  const found: number[] = [];
  const pattern = /(\d+(?:\.\d+)?)\s*(ms|s|µs|us)\b/gi;
  for (const match of entry.message.matchAll(pattern)) {
    const unit = match[2]!.toLowerCase();
    const scale = unit === "s" ? 1000 : unit === "ms" ? 1 : 0.001;
    found.push(Number(match[1]) * scale);
  }
  return found;
}

async function* zstdChunks(path: string): AsyncGenerator<Uint8Array> {
  let process: ReturnType<typeof Bun.spawn>;
  try {
    process = Bun.spawn(["zstd", "--quiet", "--decompress", "--stdout", path], {
      stdout: "pipe", stderr: "pipe",
    });
  } catch {
    throw new Error("streaming zstd requires the zstd command line tool");
  }
  const stdout = process.stdout;
  const stderr = process.stderr;
  if (!stdout || typeof stdout === "number" || !stderr || typeof stderr === "number") {
    process.kill();
    await process.exited;
    throw new Error("zstd process did not provide streaming output");
  }
  const errorOutput = new Response(stderr).text();
  const reader = stdout.getReader();
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      yield result.value;
    }
    const status = await process.exited;
    const detail = (await errorOutput).trim();
    if (status !== 0) throw new Error("could not stream zstd file " + path + (detail ? ": " + detail : ""));
  } finally {
    reader.releaseLock();
    if (process.exitCode === null) process.kill();
    await process.exited;
  }
}
