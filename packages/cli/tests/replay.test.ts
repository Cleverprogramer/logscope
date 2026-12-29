import { expect, test } from "bun:test";
import { orderReplay, replayCount } from "../src/dashboard/replay.js";
import type { LogEntry } from "../src/types.js";
const entry = (ms: number | null): LogEntry => ({
  line: ms ?? 0, raw: "", message: "", level: "INFO", unparsed: false,
  timestamp: ms === null ? null : new Date(ms),
});
test("replay orders timestamps and retains untimed entries at the end", () => {
  const entries = orderReplay([entry(20), entry(null), entry(10)]);
  expect(entries.map(e => e.timestamp?.getTime() ?? null)).toEqual([10, 20, null]);
  expect(replayCount(entries, 0)).toBe(1);
  expect(replayCount(entries, 10)).toBe(3);
  expect(replayCount([], 0)).toBe(0);
});
