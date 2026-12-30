import type { Command } from "commander";
import { getConfig } from "../config.js";
import { DEFAULT_QUERIES_FILE } from "../saved-queries.js";
import { createSnapshot, loadSnapshot, type SnapshotFilters } from "../snapshot.js";
import { renderBrief, renderBriefMarkdown } from "./brief.js";
import { collectStringOption } from "./option-collectors.js";
import { compareSnapshots } from "../analysis/investigation.js";
import React from "react";
import { render } from "ink";
import { ReplayDashboard } from "../dashboard/replay.js";
import { getTheme } from "../dashboard/themes.js";

export function registerSnapshotCommand(program: Command): void {
  const command = program.command("snapshot").description("Capture and reopen incident investigations");
  const fail = (error: unknown) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; };
  command.command("open <path>").description("Replay captured entries in the dashboard")
    .option("--speed <n>", "playback speed multiplier", "1").option("--bookmarks-file <path>")
    .action(async (path: string, options: { speed: string; bookmarksFile?: string }) => {
      try {
        const speed = Number(options.speed);
        if (!Number.isFinite(speed) || speed <= 0 || speed > 64) throw new Error("--speed must be between 0 and 64");
        const snapshot = await loadSnapshot(path);
        const config = getConfig();
        const instance = render(React.createElement(ReplayDashboard, {
          file: snapshot.name, entries: snapshot.entries, activeFilters: ["snapshot"],
          theme: getTheme(config.theme, config.colors), speed, bookmarksFile: options.bookmarksFile,
        }), { exitOnCtrlC: true });
        await instance.waitUntilExit();
      } catch (error) { fail(error); }
    });
  command.command("compare <before> <after>").option("--json", "output comparison as JSON")
    .action(async (before: string, after: string, options: { json?: boolean }) => {
      try {
        const result = compareSnapshots(await loadSnapshot(before), await loadSnapshot(after));
        if (options.json) console.log(JSON.stringify(result, null, 2));
        else {
          console.log(`${result.before.name} → ${result.after.name}`);
          console.log(`lines Δ ${result.delta.lines} · errors Δ ${result.delta.errors} · p95 ms Δ ${result.delta.p95Ms ?? "n/a"}`);
          console.log(`groups: ${result.groups.added.length} added, ${result.groups.resolved.length} resolved, ${result.groups.changed.length} changed`);
        }
      } catch (error) { fail(error); }
    });
  command.command("create <path> <files...>").description("Save selected entries and findings to a new file")
    .option("--name <name>", "incident name")
    .option("--level <levels>", "filter by level")
    .option("--grep <pattern>", "filter by text or regex")
    .option("--where <query>", "structured filter expression")
    .option("--query <name>", "apply a saved query")
    .option("--queries-file <path>", "saved queries file", DEFAULT_QUERIES_FILE)
    .option("--since <when>", "lower time bound")
    .option("--after <when>", "lower time bound")
    .option("--before <when>", "upper time bound")
    .option("--exclude <glob>", "exclude matching files", collectStringOption, [])
    .action(async (path: string, files: string[], options: SnapshotFilters & { name?: string }) => {
      try {
        const { name, ...filters } = options;
        const snapshot = await createSnapshot(path, files, filters, name, getConfig().severity);
        console.log(`saved ${path} (${snapshot.entries.length} entries)`);
      } catch (error) { fail(error); }
    });
  command.command("show <path>").description("Show saved findings")
    .option("--json", "output snapshot data")
    .option("--markdown", "render findings as Markdown")
    .option("--entries", "include captured entries in JSON output")
    .action(async (path: string, options: { json?: boolean; markdown?: boolean; entries?: boolean }) => {
      try {
        if (options.entries && !options.json) throw new Error("--entries requires --json");
        const snapshot = await loadSnapshot(path);
        if (options.json) {
          const { entries, ...summary } = snapshot;
          console.log(JSON.stringify(options.entries ? snapshot : summary, null, 2));
        } else if (options.markdown) console.log(renderBriefMarkdown(snapshot.name, snapshot.findings));
        else console.log(renderBrief(snapshot.name, snapshot.findings).join("\n"));
      } catch (error) { fail(error); }
    });
}
