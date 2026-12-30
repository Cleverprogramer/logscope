import { expect, test } from "bun:test";
import { csvCell, entryCsv, entryJsonl, groupCsv, serviceCsv, streamEntryCsv, streamEntryJsonl } from "../src/csv.js";
import type { LogEntry } from "../src/types.js";

test("CSV quotes commas, newlines and quotes", () => {
  expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"');
  expect(csvCell(null)).toBe("");
  expect(csvCell({ x: 1 })).toBe('"{""x"":1}"');
});

test("entry and summary CSV include selected fields", () => {
  const entries: LogEntry[] = [{ line: 2, raw: "", message: "done 10ms", level: "ERROR",
    timestamp: null, unparsed: false, metadata: { service: "api", nested: { n: 4 } } }];
  expect([...entryCsv(entries, ["line", "metadata.nested.n", "message"])].join(""))
    .toBe("line,metadata.nested.n,message\r\n3,4,done 10ms\r\n");
  expect([...groupCsv(entries)].join("")).toContain("ERROR,1,done 10ms");
  expect([...serviceCsv(entries)].join("")).toContain("api,1,1,100,10,1");
  expect(() => entryCsv(entries, ["bad"])).toThrow();
});

test("streaming entry CSV preserves selected fields and redacts values", async () => {
  const entries: LogEntry[] = [{ line: 0, raw: "token=abc user@example.com", message: "token=abc user@example.com", level: "INFO",
    timestamp: null, unparsed: false, metadata: { service: "api" } }];
  async function* source() { yield* entries; }
  const rows: string[] = [];
  for await (const row of streamEntryCsv(source(), ["level", "message", "metadata.service"], true)) rows.push(row);
  expect(rows.join("")).toBe("level,message,metadata.service\r\nINFO,token=[REDACTED] [REDACTED_EMAIL],api\r\n");
});

test("JSONL export selects fields, preserves metadata and applies redaction", () => {
  const entries: LogEntry[] = [{ line: 2, raw: "token=abc", message: "failed user@example.com", level: "ERROR",
    timestamp: null, unparsed: false, metadata: { service: "api", token: "abc" } }];
  const rows = [...entryJsonl(entries, ["line", "level", "message", "metadata"], true)];
  expect(rows).toHaveLength(1);
  expect(JSON.parse(rows[0]!)).toEqual({ line: 3, level: "ERROR", message: "failed [REDACTED_EMAIL]",
    metadata: { service: "api", token: "[REDACTED]" } });
});

test("streaming JSONL writes one object per line", async () => {
  async function* entries() {
    yield { line: 0, raw: "", message: "one", level: "INFO", timestamp: null, unparsed: false } satisfies LogEntry;
    yield { line: 1, raw: "", message: "two", level: "WARN", timestamp: null, unparsed: false } satisfies LogEntry;
  }
  const rows: string[] = [];
  for await (const row of streamEntryJsonl(entries(), ["line", "level", "message"])) rows.push(row);
  expect(rows.map(row => JSON.parse(row))).toEqual([{ line: 1, level: "INFO", message: "one" }, { line: 2, level: "WARN", message: "two" }]);
});
