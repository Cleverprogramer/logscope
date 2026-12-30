import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { compareSchemas, schemaGateViolations, schemaPolicyViolations, summarizeSchema, type SchemaGateRule } from "../analysis/schema.js";
import { collectStringOption } from "./option-collectors.js";

const GATE_RULES = new Set<SchemaGateRule>(["any", "breaking", "added", "removed", "type-change", "missing-rate"]);

function parseGateRules(value?: string): SchemaGateRule[] {
  if (!value) return [];
  const rules = value.split(",").map((rule) => rule.trim()).filter(Boolean);
  const invalid = rules.filter((rule) => !GATE_RULES.has(rule as SchemaGateRule));
  if (invalid.length > 0) {
    throw new Error(`unknown schema gate rule: ${invalid.join(", ")}; use any, breaking, added, removed, type-change, or missing-rate`);
  }
  return [...new Set(rules as SchemaGateRule[])];
}

function collectPath(value: string, previous: string[]): string[] {
  if (!value.startsWith("/")) throw new Error(`schema paths must be JSON Pointers beginning with /: ${value}`);
  previous.push(value);
  return previous;
}

export function registerSchemaCommand(program: Command) {
  program.command("schema").description("Explore metadata fields and compare their types")
    .argument("<files...>").option("--against <file>", "compare with a previous log file")
    .option("--fail-on <changes>", "fail CI on any, breaking, added, removed, type-change, or missing-rate changes")
    .option("--require-field <path>", "require a JSON Pointer metadata path; repeat for multiple fields", collectPath, [])
    .option("--forbid-field <path>", "fail when a JSON Pointer metadata path exists; repeat for multiple fields", collectPath, [])
    .option("--exclude <glob>", "exclude matching input files; repeat or comma-separate", collectStringOption, [])
    .option("--json").action(async (files: string[], options: {
      against?: string; failOn?: string; requireField: string[]; forbidField: string[]; exclude: string[]; json?: boolean;
    }) => {
      try {
        if ([...files, ...(options.against ? [options.against] : [])].filter(p => p === "-").length > 1)
          throw new Error("stdin may only be read once");
        const gateRules = parseGateRules(options.failOn);
        if (gateRules.length > 0 && !options.against) throw new Error("--fail-on requires --against");
        const current = summarizeSchema((await readLogFiles(files, { exclude: options.exclude })).entries);
        const changes = options.against ? compareSchemas(summarizeSchema((await readLogFiles([options.against], { exclude: options.exclude })).entries), current) : null;
        const violations = [
          ...(changes ? schemaGateViolations(changes, gateRules) : []),
          ...schemaPolicyViolations(current, { required: options.requireField, forbidden: options.forbidField }),
        ];
        if (options.json) console.log(JSON.stringify({ current, changes, violations }, null, 2));
        else {
          console.log("field\ttypes\tpresent\tmissing");
          for (const f of current.fields) console.log([f.path, Object.keys(f.types).sort().join("|"), f.present, f.missing].join("\t"));
          if (changes) {
            for (const f of changes.added) console.log("+ " + f.path);
            for (const f of changes.removed) console.log("- " + f.path);
            for (const f of changes.changed) console.log("~ " + f.path + (f.typesChanged ? " types" : "") + (f.missingRateChanged ? " missing rate" : ""));
          }
          if (violations.length > 0) {
            console.error(`schema validation failed (${violations.length} violation${violations.length === 1 ? "" : "s"}):`);
            for (const violation of violations) console.error(`- ${violation}`);
          }
        }
        if (violations.length > 0) process.exitCode = 1;
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}
