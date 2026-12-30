import { expect, test } from "bun:test";
import { csvCell, entryCsv, groupCsv, serviceCsv, streamEntryCsv } from "../src/csv.js";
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
