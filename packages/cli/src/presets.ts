import { readFile, writeFile, rename, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { compileFormat } from "./parser/custom.js";

export const DEFAULT_PRESETS_FILE = ".logscope-presets.json";
export const BUILTIN_PRESETS: Record<string, string> = {
  "iso-level": "{timestamp} {level} {message}",
  "bracket-level": "[{timestamp}] [{level}] {message}",
  "logfmt": "level={level} msg={message}",
};
type Presets = Record<string, string>;

function validateName(name: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name)) throw new Error("preset name must contain letters, numbers, underscores or hyphens");
}

export async function readPresets(path: string, allowMissing = false): Promise<Presets> {
  let text: string;
  try { text = await readFile(path, "utf8"); }
  catch (error) {
    if (allowMissing && (error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid presets file");
  const result: Presets = {};
  for (const [name, format] of Object.entries(value)) {
    validateName(name);
    if (typeof format !== "string") throw new Error("invalid preset format: " + name);
    compileFormat(format);
    Object.defineProperty(result, name, { value: format, enumerable: true, writable: true, configurable: true });
  }
  return result;
}

async function writePresets(path: string, presets: Presets) {
  const temp = path + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temp, JSON.stringify(presets, null, 2) + "\n", { flag: "wx" });
    await rename(temp, path);
  } finally { await rm(temp, { force: true }); }
}

export async function getPreset(path: string, name: string) {
  validateName(name);
  const presets = await readPresets(path, true);
  if (Object.hasOwn(presets, name)) return presets[name]!;
  if (Object.hasOwn(BUILTIN_PRESETS, name)) return BUILTIN_PRESETS[name]!;
  throw new Error("unknown parser preset: " + name);
}

export async function savePreset(path: string, name: string, format: string, replace = false) {
  validateName(name); compileFormat(format);
  const presets = await readPresets(path, true);
  if ((Object.hasOwn(presets, name) || Object.hasOwn(BUILTIN_PRESETS, name)) && !replace)
    throw new Error("preset already exists: " + name);
  Object.defineProperty(presets, name, { value: format, enumerable: true, writable: true, configurable: true });
  await writePresets(path, presets);
}

export async function removePreset(path: string, name: string) {
  validateName(name);
  const presets = await readPresets(path);
  if (!Object.hasOwn(presets, name)) throw new Error("unknown parser preset: " + name);
  delete presets[name];
  await writePresets(path, presets);
}
