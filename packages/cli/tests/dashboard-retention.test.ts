import { expect, test } from "bun:test";
import { retainRecent } from "../src/dashboard/retention.js";

test("dashboard retention keeps the newest entries in their original order", () => {
  expect(retainRecent(["a", "b", "c", "d"], 3)).toEqual(["b", "c", "d"]);
  expect(retainRecent(["a", "b"], 3)).toEqual(["a", "b"]);
  expect(() => retainRecent([], 0)).toThrow("positive integer");
});
