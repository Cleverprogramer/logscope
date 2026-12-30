import { readdir, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { readLogFile } from "./reader.js";

/** Discover numeric rotations such as app.log.1 and app.log.2.gz. */
export async function rotationHistory(path: string) {
  const directory = dirname(path), base = basename(path);
  const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^${escaped}\\.(\\d+)(?:\\.(?:gz|gzip|zst|zstd))?$`, "i");
  const files: Array<{ path: string; generation: number }> = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (entry.name === base) files.push({ path: join(directory, entry.name), generation: 0 });
    else {
      const match = pattern.exec(entry.name);
      if (match && Number.isSafeInteger(Number(match[1])) && Number(match[1]) > 0)
        files.push({ path: join(directory, entry.name), generation: Number(match[1]) });
    }
  }
  if (!files.length) throw new Error("no matching log files found");
  files.sort((a, b) => b.generation - a.generation || a.path.localeCompare(b.path));
  const rows = [];
  let previousLast: number | null = null;
  let previousGeneration: number | null = null;
  for (const file of files) {
    const [result, info] = await Promise.all([readLogFile(file.path), stat(file.path)]);
    let first: number | null = null, last: number | null = null;
    for (const entry of result.entries) if (entry.timestamp) {
      const time = entry.timestamp.getTime();
      first = Math.min(first ?? time, time); last = Math.max(last ?? time, time);
    }
    rows.push({ ...file, bytes: info.size, lines: result.totalLines,
      missingGenerations: previousGeneration === null ? 0 : Math.max(0, previousGeneration - file.generation - 1),
      first: first === null ? null : new Date(first).toISOString(),
      last: last === null ? null : new Date(last).toISOString(),
      gapFromPreviousMs: first === null || previousLast === null ? null : first - previousLast });
    previousLast = last;
    previousGeneration = file.generation;
  }
  return rows;
}
