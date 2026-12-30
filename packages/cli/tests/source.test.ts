import { expect, test } from "bun:test";
import { journalArgs, kubernetesArgs } from "../src/commands/source.js";

test("Kubernetes adapter builds argument-safe kubectl invocations", () => {
  expect(kubernetesArgs({ pod: "api-0", namespace: "prod", container: "app", follow: true, since: "10m" }))
    .toEqual(["logs", "api-0", "--namespace", "prod", "--container", "app", "--follow", "--since", "10m"]);
  expect(() => kubernetesArgs({})).toThrow("provide --pod or --selector");
  expect(() => kubernetesArgs({ pod: "api", selector: "app=api" })).toThrow("either");
});

test("journal adapter includes unit and optional follow bounds", () => {
  expect(journalArgs({ unit: "api.service", since: "1 hour ago", lines: "200", follow: true }))
    .toEqual(["--output=cat", "--unit", "api.service", "--since", "1 hour ago", "--lines", "200", "--follow"]);
});
