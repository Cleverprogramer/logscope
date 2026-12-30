import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsvLog } from "../src/parser/csv.js";
import { readLogFile } from "../src/reader.js";
import { streamEntries, streamSummary } from "../src/stream.js";
import { toggleBookmark, readBookmarks, removeBookmark } from "../src/bookmarks.js";
import { completeQuery } from "../src/dashboard/query-completion.js";
import { trendPeriods } from "../src/analysis/investigation.js";
import { renderFlowDiagram } from "../src/analysis/flow-diagram.js";
import { rotationHistory } from "../src/rotation.js";
import { loadReportTemplate, reportTitle } from "../src/report-template.js";
import type { LogEntry } from "../src/types.js";

const cli = fileURLToPath(new URL("../src/index.ts", import.meta.url));
async function fixture(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "logscope-extensions-"));
  try { await run(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}
function invoke(cwd: string, args: string[]) {
  const result = Bun.spawnSync([process.execPath, cli, ...args], { cwd, env: { ...process.env, HOME: cwd, NO_COLOR: "1" } });
  return { code: result.exitCode, out: result.stdout.toString(), err: result.stderr.toString() };
}
function entry(time: string, level: LogEntry["level"] = "INFO"): LogEntry {
  return { line: 0, raw: "event", message: "event", level, timestamp: new Date(time), unparsed: false };
}

test("CSV supports quoted fields and multiline records in batch and streaming reads", async () => {
  await fixture(async dir => {
    const csv = '\uFEFF"timestamp",level,message,service\n2026-01-01T00:00:00Z,ERROR,"a, ""quoted""\nmessage",api\n2026-01-02T00:00:00Z,INFO,ok,worker\n';
    const path = join(dir, "app.csv");
    await writeFile(path, csv);
    const parsed = parseCsvLog(csv);
    expect(parsed.entries.map(e => e.message)).toEqual(['a, "quoted"\nmessage', "ok"]);
    expect(parsed.entries[0]!.metadata?.service).toBe("api");
    expect(parsed.entries.map(e => e.line)).toEqual([1, 3]);
    expect((await readLogFile(path)).entries).toEqual(parsed.entries);
    const streamed: LogEntry[] = [];
    for await (const row of streamEntries([path])) streamed.push(row);
    expect(streamed.map(e => e.message)).toEqual(parsed.entries.map(e => e.message));
    expect((await streamSummary([path])).levels.ERROR).toBe(1);
    expect(() => parseCsvLog('message,level\n"unfinished,ERROR')).toThrow("unterminated");
    expect(() => parseCsvLog("message,level\nonly-one")).toThrow("column count");
  });
});

test("snapshots compare metrics and trends use UTC weeks starting Monday", async () => {
  const rows = [entry("2026-01-04T23:59:00Z", "ERROR"), entry("2026-01-05T00:01:00Z")];
  expect(trendPeriods(rows, "week").map(r => r.start)).toEqual(["2025-12-29T00:00:00.000Z", "2026-01-05T00:00:00.000Z"]);
  expect(trendPeriods(rows, "day")[1]!.delta?.errorRate).toBe(-1);
  await fixture(async dir => {
    await writeFile(join(dir, "app.log"), "2026-01-01T00:00:00Z ERROR failed\n2026-01-02T00:00:00Z INFO ok\n");
    expect(invoke(dir, ["snapshot", "create", "before.json", "app.log"]).code).toBe(0);
    expect(invoke(dir, ["snapshot", "create", "after.json", "app.log", "--level", "info"]).code).toBe(0);
    const compared = invoke(dir, ["snapshot", "compare", "before.json", "after.json", "--json"]);
    expect(compared.code).toBe(0);
    expect(JSON.parse(compared.out).delta.errors).toBe(-1);
    expect(JSON.parse(invoke(dir, ["trends", "app.log", "--json"]).out)).toHaveLength(2);
  });
});

test("bookmarks persist and query suggestions complete fields and values", async () => {
  await fixture(async dir => {
    const path = join(dir, "bookmarks.json"), row = entry("2026-01-01T00:00:00Z");
    const saved = await toggleBookmark(path, row);
    expect((await readBookmarks(path))[0]!.entry.timestamp).toEqual(row.timestamp);
    await removeBookmark(path, saved[0]!.id);
    expect(await readBookmarks(path)).toEqual([]);
    await toggleBookmark(path, row);
    expect(await toggleBookmark(path, row)).toEqual([]);
  });
  const fields = [{ field: "service.name", value: '"api"', count: 2 }];
  expect(completeQuery("serv", fields)).toContain("service.name");
  expect(completeQuery("level = er", fields)).toContain("level = error");
  expect(completeQuery("service.name = ", fields)).toContain('service.name = "api"');
  expect(completeQuery("level ", fields)[0]).toBe("level =");
});

test("report templates, batch jobs, and timezone options work through the CLI", async () => {
  await fixture(async dir => {
    await writeFile(join(dir, "app.log"), "2026-01-01T00:00:00Z ERROR failed\n");
    await writeFile(join(dir, "template.json"), JSON.stringify({ title: "Daily {date} {sources}", format: "markdown", top: 1 }));
    expect((await loadReportTemplate(join(dir, "template.json"))).top).toBe(1);
    expect(reportTitle("{date} {sources}", ["a"], new Date("2026-01-01Z"))).toBe("2026-01-01 a");
    const report = invoke(dir, ["report", "app.log", "--template", "template.json"]);
    expect(report.code).toBe(0);
    expect(report.out).toContain("# logscope report — Daily");
    await writeFile(join(dir, "jobs.json"), JSON.stringify({ jobs: [
      { name: "summary", kind: "stats", files: ["app.log"] }, { name: "days", kind: "trends", files: ["app.log"] },
    ] }));
    const batch = invoke(dir, ["batch", "jobs.json"]);
    expect(batch.code).toBe(0);
    expect(JSON.parse(batch.out).map((j: { name: string }) => j.name)).toEqual(["summary", "days"]);
    const zoned = invoke(dir, ["--timezone", "America/New_York", "read", "app.log", "--quiet"]);
    expect(zoned.code).toBe(0);
    expect(zoned.out).toContain("2025-12-31 19:00:00");
    const json = invoke(dir, ["--timezone", "America/New_York", "read", "app.log", "--out", "jsonl"]);
    expect(JSON.parse(json.out).timestamp).toBe("2026-01-01T00:00:00.000Z");
    expect(invoke(dir, ["--timezone", "invalid-zone", "read", "app.log"]).code).toBe(1);
  });
});

test("rotation history follows numeric generations and diagrams quote service labels", async () => {
  await fixture(async dir => {
    const path = join(dir, "app.log");
    await writeFile(path + ".1", "2026-01-01T00:00:00Z INFO old\n");
    await writeFile(path, "2026-01-01T00:01:00Z INFO new\n");
    const rows = await rotationHistory(path);
    expect(rows.map(r => r.generation)).toEqual([1, 0]);
    expect(rows[1]!.gapFromPreviousMs).toBe(60_000);
    expect(invoke(dir, ["rotation", "app.log", "--json"]).code).toBe(0);
    const edge = { from: 'api "one"', to: "worker", requests: 2, spans: 2, latency: { count: 0, p50: null, p95: null, p99: null, max: null } };
    expect(renderFlowDiagram([edge], "mermaid")).toContain("#quot;");
    expect(renderFlowDiagram([edge], "dot")).toContain("digraph services");
    expect(await readFile(path, "utf8")).toContain("new");
  });
});
