import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { buildSpanTraces, type SpanNode } from "../analysis/spans.js";

export function registerSpansCommand(program: Command) {
  program.command("spans").description("Read OpenTelemetry span IDs and parent relationships from logs")
    .argument("<files...>").option("--trace <id>", "show one trace ID").option("--json", "print JSON")
    .action(async (files: string[], options: { trace?: string; json?: boolean }) => {
      try {
        const traces = buildSpanTraces((await readLogFiles(files)).entries, options.trace);
        if (options.json) console.log(JSON.stringify(traces, null, 2));
        else if (!traces.length) console.log("no OpenTelemetry spans found");
        else for (const trace of traces) {
          console.log(`trace ${trace.traceId} · ${trace.spans} spans`);
          const critical = trace.criticalPath;
          console.log(`  critical path ${critical.complete ? `${critical.durationMs} ms` : "incomplete timing"}: ` +
            critical.spans.map(span => `${span.service}/${span.name}`).join(" → "));
          for (const root of trace.roots) render(root, 0);
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}

function render(span: SpanNode, depth: number) {
  console.log(`${"  ".repeat(depth)}${span.service} ${span.name} · ${span.durationMs ?? "?"} ms · ${span.status ?? "status unknown"}`);
  span.children.forEach(child => render(child, depth + 1));
}
