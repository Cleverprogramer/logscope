import { expect, test } from "bun:test";
import { compareDimensionPerformance, comparePerformance, regressionExitCode } from "../src/analysis/regression.js";
import type { LogEntry } from "../src/types.js";

const entry = (duration: number, level: LogEntry["level"] = "INFO"): LogEntry => ({
  line: 0, raw: "", message: duration + "ms", level, timestamp: null, unparsed: false,
});

test("regression compares relative latency and error rate points", () => {
  const target = comparePerformance([entry(100), entry(100)], [entry(130), entry(130, "ERROR")],
    { p95Increase: 20, errorIncrease: 10 });
  expect(target.checks.map(c => [c.increase, c.status])).toEqual([[30, "regression"], [50, "regression"]]);
  expect(regressionExitCode(target.checks)).toBe(1);
});

test("regression handles missing samples and zero baseline", () => {
  const target = comparePerformance([entry(0)], [entry(5)], { p95Increase: 20 });
  expect(target.checks[0]?.status).toBe("regression");
  expect(regressionExitCode(comparePerformance([], [entry(1)], { errorIncrease: 1 }).checks)).toBe(2);
  expect(() => comparePerformance([], [], {})).toThrow();
});

test("dimension regression compares service and route independently", () => {
  const before: LogEntry[] = [
    { ...entry(100), metadata: { service: "api", route: "/users/1" }, message: "GET /users/1 100ms" },
    { ...entry(100), metadata: { service: "worker", route: "/jobs/1" }, message: "GET /jobs/1 100ms" },
  ];
  const after: LogEntry[] = [
    { ...entry(150), metadata: { service: "api", route: "/users/2" }, message: "GET /users/2 150ms" },
    { ...entry(100), metadata: { service: "worker", route: "/jobs/2" }, message: "GET /jobs/2 100ms" },
  ];
  const services = compareDimensionPerformance(before, after, "service", { p95Increase: 20 });
  expect(services.map(row => [row.name, row.checks[0]?.status])).toEqual([["api", "regression"], ["worker", "pass"]]);
  const routes = compareDimensionPerformance(before, after, "route", { p95Increase: 20 });
  expect(routes.map(row => row.name)).toEqual(["/jobs/:id", "/users/:id"]);
  expect(routes[1]?.checks[0]?.status).toBe("regression");
  expect(regressionExitCode(services.flatMap(row => row.checks))).toBe(1);
});
