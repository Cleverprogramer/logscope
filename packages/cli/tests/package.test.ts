import { expect, test } from "bun:test";

test("npm package exposes only the Bun CLI source and its release docs", async () => {
  const pkg = await Bun.file(new URL("../package.json", import.meta.url)).json() as {
    bin: Record<string, string>;
    files: string[];
    license: string;
    scripts: Record<string, string>;
  };

  expect(pkg.bin.logscope).toBe("./src/index.ts");
  expect(pkg.files).toEqual(["src", "scripts/build.ts", "README.md", "LICENSE"]);
  expect(pkg.license).toBe("MIT");
  expect(pkg.scripts.prepublishOnly).toContain("release:check");
  expect(await Bun.file(new URL("../README.md", import.meta.url)).exists()).toBe(true);
  expect(await Bun.file(new URL("../LICENSE", import.meta.url)).exists()).toBe(true);
  expect(await Bun.file(new URL("../scripts/build.ts", import.meta.url)).exists()).toBe(true);
});
