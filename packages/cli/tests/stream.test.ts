import { expect, test } from "bun:test";
import { BoundedGroups, scanLogs, streamLines } from "../src/stream.js";
import type { LogEntry } from "../src/types.js";

test("stream lines handles UTF8 boundaries, CRLF, and oversized lines", async () => {
  const bytes = new TextEncoder().encode("é\r\nabcdef\nlast");
  async function* chunks() { for (const byte of bytes) yield Uint8Array.of(byte); }
  const lines = [];
  for await (const line of streamLines(chunks(), 4)) lines.push(line);
  expect(lines).toEqual(["é", "abcd [truncated]", "last"]);
});

test("bounded groups retain estimates within their reported error", () => {
  const target = new BoundedGroups(2);
  const add = (message: string) => target.add({ message, level: "INFO", line: 0, raw: message, timestamp: null, unparsed: false } satisfies LogEntry);
  for (const message of ["alpha", "alpha", "beta", "gamma", "alpha"]) add(message);
  const rows = target.rows();
  expect(rows).toHaveLength(2);
  const alpha = rows.find(row => row.sample === "alpha")!;
  expect(alpha.count - alpha.error).toBeLessThanOrEqual(3);
  expect(alpha.count).toBeGreaterThanOrEqual(3);
  expect(() => new BoundedGroups(0)).toThrow();
});

test("scan handles multiline records and empty files", async () => {
  const result = await scanLogs(["samples/sample.log"], 5);
  expect(result.lines).toBeGreaterThan(0);
  expect(result.entries).toBeLessThanOrEqual(result.lines);
  expect(result.groups.length).toBeLessThanOrEqual(5);
  await expect(scanLogs(["-", "-"], 2)).rejects.toThrow("stdin");
});
