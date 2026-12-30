import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { compileQuery } from "./query.js";

export const DEFAULT_QUERIES_FILE = ".logscope-queries.json";
type SavedQueries = Record<string, string>;

function validateName(name: string): void {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name)) throw new Error("query name must contain letters, numbers, underscores or hyphens");
}

export async function readQueries(path: string, allowMissing = false): Promise<SavedQueries> {
  let text: string;
  try { text = await readFile(path, "utf8"); }
  catch (error) {
    if (allowMissing && (error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid queries file");
  const queries: SavedQueries = Object.create(null);
  for (const [name, expression] of Object.entries(value)) {
    validateName(name);
    if (typeof expression !== "string") throw new Error(`invalid saved query: ${name}`);
    compileQuery(expression);
    queries[name] = expression;
  }
  return queries;
}

async function writeQueries(path: string, queries: SavedQueries): Promise<void> {
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(queries, null, 2) + "\n", { flag: "wx" });
    await rename(temp, path);
  } finally { await rm(temp, { force: true }); }
}

export async function getQuery(path: string, name: string): Promise<string> {
  validateName(name);
  const queries = await readQueries(path, true);
  if (!Object.hasOwn(queries, name)) throw new Error(`unknown saved query: ${name}`);
  return queries[name]!;
}

export async function saveQuery(path: string, name: string, expression: string, replace = false): Promise<void> {
  validateName(name);
  compileQuery(expression);
  const queries = await readQueries(path, true);
  if (Object.hasOwn(queries, name) && !replace) throw new Error(`query already exists: ${name}`);
  Object.defineProperty(queries, name, { value: expression, enumerable: true, writable: true, configurable: true });
  await writeQueries(path, queries);
}

export async function removeQuery(path: string, name: string): Promise<void> {
  validateName(name);
  const queries = await readQueries(path);
  if (!Object.hasOwn(queries, name)) throw new Error(`unknown saved query: ${name}`);
  delete queries[name];
  await writeQueries(path, queries);
}

export interface QueryOptions { query?: string; queriesFile?: string; where?: string }

/** Combine a saved expression with an explicit filter using AND. */
export async function resolveQuery(options: QueryOptions): Promise<string | undefined> {
  if (!options.query) return options.where;
  const saved = await getQuery(options.queriesFile ?? DEFAULT_QUERIES_FILE, options.query);
  if (!options.where) return saved;
  compileQuery(options.where);
  return `(${saved}) AND (${options.where})`;
}
