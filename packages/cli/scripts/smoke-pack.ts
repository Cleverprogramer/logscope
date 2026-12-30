import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tempDir = await mkdtemp(join(tmpdir(), "logscope-npm-smoke-"));

function run(args: string[], cwd: string) {
  const result = Bun.spawnSync(args, { cwd, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) {
    throw new Error(`${args.join(" ")} failed:\n${result.stderr.toString()}${result.stdout.toString()}`);
  }
  return result.stdout.toString();
}

try {
  run(["bun", "pm", "pack", "--destination", tempDir], packageDir);
  const tarball = (await readdir(tempDir)).find((file) => file.endsWith(".tgz"));
  if (!tarball) throw new Error("package tarball was not created");

  await writeFile(join(tempDir, "package.json"), JSON.stringify({ private: true }));
  run(["bun", "add", "--no-save", join(tempDir, tarball)], tempDir);

  const output = run([join(tempDir, "node_modules", ".bin", "logscope"), "--help"], tempDir);
  if (!output.includes("Usage: logscope")) throw new Error("installed logscope did not print CLI help");
  console.log("packed install smoke check passed");
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
