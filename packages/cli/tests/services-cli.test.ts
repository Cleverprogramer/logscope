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

test("stream export supports bounded groups and service summaries", () => {
  const services = run(["export", "-", "--stream", "--kind", "services"]);
  expect(services.exitCode).toBe(0);
  expect(services.stdout.toString()).toContain("service,lines,errors,errorPercent,p95Ms,durationSamples");
  expect(services.stdout.toString()).toContain("api,1,1,100,25");
  const groups = run(["export", "-", "--stream", "--kind", "groups", "--max-groups", "2"]);
  expect(groups.exitCode).toBe(0);
  expect(groups.stdout.toString()).toContain("level,count_estimate,max_overcount,sample");
  expect(groups.stdout.toString()).toContain("ERROR,1,0");
});
