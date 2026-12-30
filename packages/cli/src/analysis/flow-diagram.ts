import { serviceFlows } from "./flow.js";

type Edge = ReturnType<typeof serviceFlows>[number];

/** Render observed service edges using generated node IDs and quoted labels. */
export function renderFlowDiagram(edges: Edge[], format: "mermaid" | "dot"): string {
  const names = [...new Set(edges.flatMap(edge => [edge.from, edge.to]))].sort();
  const ids = new Map(names.map((name, i) => [name, `n${i}`]));
  if (format === "dot") {
    return ["digraph services {", ...names.map(name => `  ${ids.get(name)} [label=${JSON.stringify(name)}];`),
      ...edges.map(e => `  ${ids.get(e.from)} -> ${ids.get(e.to)} [label=${JSON.stringify(String(e.requests))}];`), "}"].join("\n");
  }
  const label = (name: string) => name.replace(/&/g, "#38;").replace(/"/g, "#quot;").replace(/</g, "#60;").replace(/>/g, "#62;").replace(/[\r\n]/g, " ");
  return ["flowchart LR", ...names.map(name => `  ${ids.get(name)}["${label(name)}"]`),
    ...edges.map(e => `  ${ids.get(e.from)} -->|${e.requests}| ${ids.get(e.to)}`)].join("\n");
}
