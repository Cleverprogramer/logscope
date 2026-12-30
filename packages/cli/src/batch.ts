import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { computeBrief } from "./commands/brief.js";
import { summarizeStats } from "./commands/stats.js";
import { trendPeriods } from "./analysis/investigation.js";
import { makeFilter, type LevelFilterOptions } from "./filter.js";
import { readLogFiles } from "./reader.js";

type Job = { name: string; kind: "stats" | "brief" | "trends"; files: string[]; filters?: LevelFilterOptions; period?: "day" | "week" };
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export async function loadBatch(path: string): Promise<Job[]> {
  const value: unknown = JSON.parse(await readFile(path, "utf8"));
  if (!record(value) || !Array.isArray(value.jobs) || !value.jobs.length) throw new Error("batch requires a nonempty jobs array");
  const names = new Set<string>();
  return value.jobs.map((raw: unknown) => {
    if (!record(raw) || typeof raw.name !== "string" || !raw.name.trim() || names.has(raw.name) ||
        typeof raw.kind !== "string" || !["stats", "brief", "trends"].includes(raw.kind) ||
        !Array.isArray(raw.files) || !raw.files.length || !raw.files.every(f => typeof f === "string" && f.length > 0 && f !== "-") ||
        (raw.period !== undefined && raw.period !== "day" && raw.period !== "week") ||
        (raw.filters !== undefined && (!record(raw.filters) || Object.entries(raw.filters).some(([key, val]) =>
          !["level", "grep", "where", "since", "after", "before"].includes(key) || typeof val !== "string"))))
      throw new Error("invalid batch job or duplicate name");
    names.add(raw.name);
    const job = raw as unknown as Job;
    return { ...job, files: job.files.map(file => resolve(dirname(path), file)) };
  });
}

/** Run each configured analysis and retain failures alongside successful results. */
export async function runBatch(path: string) {
  const jobs = await loadBatch(path);
  const results = [];
  for (const job of jobs) {
    try {
      const matches = makeFilter(job.filters ?? {});
      const entries = (await readLogFiles(job.files)).entries.filter(matches);
      const data = job.kind === "stats" ? summarizeStats(entries) :
        job.kind === "brief" ? computeBrief(entries) : trendPeriods(entries, job.period ?? "day");
      results.push({ name: job.name, kind: job.kind, data });
    } catch (error) {
      results.push({ name: job.name, kind: job.kind, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return results;
}
