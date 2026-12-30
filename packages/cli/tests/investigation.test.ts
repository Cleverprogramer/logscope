import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { highlightMatches, nextMatchIndex } from "../src/dashboard/entries.js";
import { getQuery, readQueries, removeQuery, resolveQuery, saveQuery } from "../src/saved-queries.js";
import { createSnapshot, loadSnapshot } from "../src/snapshot.js";
import { sortTimeline } from "../src/timeline.js";
import type { LogEntry } from "../src/types.js";

const cli = fileURLToPath(new URL("../src/index.ts", import.meta.url));
async function fixture(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "logscope-investigation-"));
  try { await run(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}
function invoke(cwd: string, args: string[]) {
  const result = Bun.spawnSync([process.execPath, cli, ...args], { cwd, env: { ...process.env, HOME: cwd, NO_COLOR: "1" } });
  return { code: result.exitCode, out: result.stdout.toString(), err: result.stderr.toString() };
}
const entry = (timestamp: string | null, message: string): LogEntry => ({
  timestamp: timestamp ? new Date(timestamp) : null, message, raw: message, line: 0, level: "INFO", unparsed: false,
});

describe("investigation timelines", () => {
  test("sorts without mutating, keeps equal timestamps stable and untimed entries last", () => {
    const input = [entry(null, "unknown"), entry("2026-01-02", "later"), entry("2026-01-01", "first"), entry("2026-01-01", "second")];
    expect(sortTimeline(input).map(e => e.message)).toEqual(["first", "second", "later", "unknown"]);
    expect(sortTimeline(input, true).map(e => e.message)).toEqual(["later", "first", "second", "unknown"]);
    expect(input[0]!.message).toBe("unknown");
  });

  test("CLI merges sources and preserves source names in JSONL", async () => {
    await fixture(async dir => {
      await writeFile(join(dir, "a.log"), '{"timestamp":"2026-01-02T00:00:00Z","level":"error","message":"late"}\n');
      await writeFile(join(dir, "b.log"), '{"timestamp":"2026-01-01T00:00:00Z","level":"info","message":"early"}\n');
      const result = invoke(dir, ["timeline", "*.log", "--out", "jsonl"]);
      expect(result.code).toBe(0);
      const rows = result.out.trim().split("\n").map(line => JSON.parse(line));
      expect(rows.map(row => [row.message, row.source])).toEqual([["early", "b.log"], ["late", "a.log"]]);
      const reverse = invoke(dir, ["timeline", "*.log", "--newest-first", "--level", "error", "--out", "jsonl"]);
      expect(JSON.parse(reverse.out).message).toBe("late");
    });
  });
});

describe("saved queries", () => {
  test("validates, replaces, combines and removes named expressions", async () => {
    await fixture(async dir => {
      const file = join(dir, "queries.json");
      await saveQuery(file, "errors", "level = error");
      expect(await getQuery(file, "errors")).toBe("level = error");
      await expect(saveQuery(file, "errors", "level = warn")).rejects.toThrow("already exists");
      await expect(saveQuery(file, "bad", "level =")).rejects.toThrow();
      expect(await resolveQuery({ query: "errors", queriesFile: file, where: "message contains timeout" }))
        .toBe("(level = error) AND (message contains timeout)");
      await saveQuery(file, "errors", "level = warn", true);
      expect(await readQueries(file)).toEqual({ errors: "level = warn" });
      await removeQuery(file, "errors");
      await expect(getQuery(file, "errors")).rejects.toThrow("unknown saved query");
      await expect(getQuery(file, "__proto__")).rejects.toThrow();
    });
  });

  test("read and timeline accept saved queries alongside explicit filters", async () => {
    await fixture(async dir => {
      await writeFile(join(dir, "app.log"), ["2026-01-01T00:00:00Z ERROR timeout", "2026-01-01T00:00:01Z ERROR failed", "2026-01-01T00:00:02Z INFO timeout"].join("\n"));
      expect(invoke(dir, ["query", "save", "errors", "level = error"]).code).toBe(0);
      for (const command of ["read", "timeline"]) {
        const result = invoke(dir, [command, "app.log", "--query", "errors", "--where", "message contains timeout", "--out", "jsonl"]);
        expect(result.code).toBe(0);
        expect(JSON.parse(result.out).message).toBe("timeout");
      }
      expect(invoke(dir, ["read", "app.log", "--query", "missing"]).code).toBe(1);
    });
  });
});

describe("incident snapshots", () => {
  test("captures filtered entries and findings independently of source files", async () => {
    await fixture(async dir => {
      const source = join(dir, "app.log"), path = join(dir, "incident.json");
      await writeFile(source, "2026-01-01T00:00:00Z ERROR timeout\n2026-01-01T00:00:01Z INFO healthy\n");
      const saved = await createSnapshot(path, [source], { level: "error" }, "Incident A");
      expect(saved.entries).toHaveLength(1);
      expect(saved.findings.levels.ERROR).toBe(1);
      await rm(source);
      const loaded = await loadSnapshot(path);
      expect(loaded.name).toBe("Incident A");
      expect(loaded.entries[0]!.message).toBe("timeout");
      await expect(createSnapshot(path, [path], {})).rejects.toThrow();
      expect(JSON.parse(await readFile(path, "utf8")).findings.levels.ERROR).toBe(1);
      const shown = invoke(dir, ["snapshot", "show", path, "--json", "--entries"]);
      expect(shown.code).toBe(0);
      expect(JSON.parse(shown.out).entries).toHaveLength(1);
    });
  });

  test("rejects malformed snapshots", async () => {
    await fixture(async dir => {
      const path = join(dir, "bad.json");
      await writeFile(path, '{"version":1,"entries":[]}');
      await expect(loadSnapshot(path)).rejects.toThrow("invalid incident snapshot");
    });
  });

  test("CLI captures a named query and renders saved findings", async () => {
    await fixture(async dir => {
      await writeFile(join(dir, "app.log"), "2026-01-01T00:00:00Z ERROR timeout\n2026-01-01T00:00:01Z INFO healthy\n");
      expect(invoke(dir, ["query", "save", "errors", "level = error", "--file", "custom.json"]).code).toBe(0);
      const created = invoke(dir, ["snapshot", "create", "incident.json", "app.log", "--query", "errors", "--queries-file", "custom.json", "--name", "API"]);
      expect(created.code).toBe(0);
      const shown = invoke(dir, ["snapshot", "show", "incident.json", "--markdown"]);
      expect(shown.code).toBe(0);
      expect(shown.out).toContain("logscope brief — API");
      expect(shown.out).toContain("timeout");
      expect(invoke(dir, ["snapshot", "create", "incident.json", "app.log"]).code).toBe(1);
      const missing = invoke(dir, ["dashboard", "app.log", "--query", "missing", "--replay"]);
      expect(missing.code).toBe(1);
      expect(missing.err).toContain("unknown saved query");
    });
  });
});

test("dashboard search highlights literal matches and wraps between rows", () => {
  expect(highlightMatches("a [x] and [X]", "[x]")).toEqual([
    { text: "a ", match: false }, { text: "[x]", match: true }, { text: " and ", match: false }, { text: "[X]", match: true },
  ]);
  expect(highlightMatches("hello", "")).toEqual([{ text: "hello", match: false }]);
  expect(nextMatchIndex(2, 3)).toBe(0);
  expect(nextMatchIndex(0, 3, true)).toBe(2);
  expect(nextMatchIndex(0, 0)).toBe(0);
});
