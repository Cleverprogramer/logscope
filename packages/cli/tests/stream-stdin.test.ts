import { expect, test } from "bun:test";
import { streamEvaluateAlertRules, validateAlertRules } from "../src/analysis/alert-rules.js";
import { streamCompareBaseline, streamCompareSeasonalBaseline } from "../src/analysis/baseline.js";
import { streamLatencySloBurn, streamSloBurn } from "../src/analysis/slo.js";

test("two-pass streaming analyses reject stdin before the first pass", async () => {
  const rules = validateAlertRules([{ name: "errors", metric: "errors", threshold: 1, window: "5m" }]);
  const message = "stdin cannot be replayed by this two-pass streaming command";
  await expect(streamCompareBaseline(["-"], 60_000)).rejects.toThrow(message);
  await expect(streamCompareSeasonalBaseline(["-"], 60_000)).rejects.toThrow(message);
  await expect(streamEvaluateAlertRules(["-"], rules)).rejects.toThrow(message);
  await expect(streamSloBurn(["-"], 99, [60_000])).rejects.toThrow(message);
  await expect(streamLatencySloBurn(["-"], 99, 200, [60_000])).rejects.toThrow(message);
});

test("streaming baseline CLI reports that stdin must be replayable", () => {
  const result = Bun.spawnSync([
    "bun", "run", "packages/cli/src/index.ts", "baseline", "-", "--stream", "--window", "1m",
  ]);
  expect(result.exitCode).toBe(1);
  expect(result.stderr.toString()).toContain("use files or omit --stream");
});
