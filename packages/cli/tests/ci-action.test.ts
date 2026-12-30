import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

test("GitHub Action delegates to regression CLI and fails on budget violations", async () => {
  const action = await readFile(new URL("../../../.github/actions/logscope-budget/action.yml", import.meta.url), "utf8");
  expect(action).toContain("bun run packages/cli/src/index.ts regression");
  expect(action).toContain("--p95-increase");
  expect(action).toContain("--error-increase");
  expect(action).toContain("--min-samples");
  expect(action).toContain("LOGSCOPE_BEFORE: ${{ inputs.before }}");
});
