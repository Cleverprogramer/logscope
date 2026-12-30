import { expect, test } from "bun:test";
import { calculateSloBurn, streamSloBurn } from "../src/analysis/slo.js";
import type { LogEntry } from "../src/types.js";

const entry = (minute: number, level: LogEntry["level"]): LogEntry => ({ line: minute, raw: "", message: "", level,
  timestamp: new Date(`2025-01-01T00:${String(minute).padStart(2, "0")}:00Z`), unparsed: false });

test("burn rates use the log's latest timestamp and error budget", () => {
  const [window] = calculateSloBurn([entry(0, "INFO"), entry(1, "ERROR"), entry(2, "INFO")], 99, [180_000]);
  expect(window).toMatchObject({ total: 3, bad: 1, observedErrorRate: 1 / 3, allowedErrorRate: 0.01, status: "page" });
  expect(window?.burnRate).toBeCloseTo(33.333);
});

test("SLO target and windows are validated", () => {
  expect(() => calculateSloBurn([], 99, [1000])).toThrow("timestamped");
  expect(() => calculateSloBurn([entry(0, "INFO")], 100, [1000])).toThrow("target");
  expect(() => calculateSloBurn([entry(0, "INFO")], 99, [])).toThrow("windows");
});

test("streaming SLO burn matches the batch calculation", async () => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "logscope-slo-stream-"));
  const file = join(dir, "events.log");
  try {
    const data = "2025-01-01T00:00:00Z INFO ok\n2025-01-01T00:01:00Z ERROR bad\n2025-01-01T00:02:00Z INFO ok\n";
    await writeFile(file, data);
    const rows = await streamSloBurn([file], 99, [180_000]);
    const expected = calculateSloBurn(data.trim().split("\n").map((line, index) => ({ line: index,
      raw: line, message: line, level: index === 1 ? "ERROR" : "INFO", timestamp: new Date(`2025-01-01T00:0${index}:00Z`), unparsed: false })), 99, [180_000])[0]!;
    expect(rows[0]!).toMatchObject(expected);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
