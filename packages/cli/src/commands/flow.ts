import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { serviceFlows } from "../analysis/flow.js";

export function registerFlowCommand(program: Command) {
  program.command("flow").description("Map cross-service requests from OpenTelemetry parent spans")
    .argument("<files...>").option("--json", "print JSON")
    .action(async (files: string[], options: { json?: boolean }) => {
      try {
        const edges = serviceFlows((await readLogFiles(files)).entries);
        if (options.json) console.log(JSON.stringify(edges, null, 2));
        else if (!edges.length) console.log("no cross-service span edges found");
        else {
          console.log("request flow\ttraces\tspans\tp95 ms");
          for (const edge of edges) console.log(`${edge.from} → ${edge.to}\t${edge.requests}\t${edge.spans}\t${edge.latency.p95 ?? "n/a"}`);
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
