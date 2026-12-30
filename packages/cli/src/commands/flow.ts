import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { serviceFlows } from "../analysis/flow.js";
import { renderFlowDiagram } from "../analysis/flow-diagram.js";
import { collectStringOption } from "./option-collectors.js";

export function registerFlowCommand(program: Command) {
  program.command("flow").description("Map cross-service requests from OpenTelemetry parent spans")
    .argument("<files...>").option("--json", "print JSON")
    .option("--diagram <format>", "render a mermaid or dot diagram")
    .option("--exclude <glob>", "exclude matching input files; repeat or comma-separate", collectStringOption, [])
    .action(async (files: string[], options: { json?: boolean; diagram?: string; exclude: string[] }) => {
      try {
        if (options.diagram && !["mermaid", "dot"].includes(options.diagram)) throw new Error("--diagram must be mermaid or dot");
        if (options.diagram && options.json) throw new Error("--diagram and --json cannot be used together");
        const edges = serviceFlows((await readLogFiles(files, { exclude: options.exclude })).entries);
        if (options.diagram) console.log(renderFlowDiagram(edges, options.diagram as "mermaid" | "dot"));
        else if (options.json) console.log(JSON.stringify(edges, null, 2));
        else if (!edges.length) console.log("no cross-service span edges found");
        else {
          console.log("request flow\ttraces\tspans\tp95 ms");
          for (const edge of edges) console.log(`${edge.from} → ${edge.to}\t${edge.requests}\t${edge.spans}\t${edge.latency.p95 ?? "n/a"}`);
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
