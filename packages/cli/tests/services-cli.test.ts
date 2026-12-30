import { expect, test } from "bun:test";

function run(args: string[]) {
  return Bun.spawnSync({ cmd: ["bun", "run", "packages/cli/src/index.ts", ...args],
    stdin: new TextEncoder().encode('{"level":"ERROR","message":"done 25ms","service":"api"}\n{"level":"INFO","message":"done 10ms","service":"worker"}\n'),
    stdout: "pipe", stderr: "pipe" });
}

test("services compares named services from stdin", () => {
  const result = run(["services", "-", "--json"]);
  expect(result.exitCode).toBe(0);
  const rows = JSON.parse(result.stdout.toString());
  expect(rows.map((r: { service: string }) => r.service)).toEqual(["api", "worker"]);
  expect(rows[0].latency.p95).toBe(25);
});

test("budget returns failure and insufficient exit codes", () => {
  const failed = run(["budget", "-", "--p95-ms", "20", "--json"]);
  expect(failed.exitCode).toBe(1);
  expect(JSON.parse(failed.stdout.toString()).checks[0].status).toBe("fail");
  expect(run(["budget", "-", "--p95-ms", "50", "--min-samples", "3"]).exitCode).toBe(2);
});
