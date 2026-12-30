import type { Command } from "commander";
import chalk from "chalk";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { renderReportBundle, type ReportComparison } from "./report-bundle.js";
import { readLogFiles } from "../reader.js";
import { makeFilter } from "../filter.js";
import { computeStats, computeStreamStats, summarizeStats } from "./stats.js";
import { renderHtmlReport, renderMarkdownReport, type ReportOptions } from "./report.js";
import { performanceSummary } from "../analysis/performance.js";
import { loadReportTemplate, reportTitle } from "../report-template.js";

export interface ReportCommandOptions extends ReportOptions {
  /** Output path (.html default, .md for markdown). */
  o?: string;
  md?: boolean;
  bundle?: boolean;
  exclude?: string[];
  compare?: string;
  template?: string;
  title?: string;
}

/**
 * `logscope report <files> -o out.html` — write a shareable report.
 */
export async function reportCommand(
  files: string[],
  options: ReportCommandOptions,
): Promise<void> {
  if (options.template) {
    const template = await loadReportTemplate(options.template);
    options = { ...options, title: options.title ?? template.title, top: options.top ?? template.top?.toString(),
      bundle: options.bundle ?? template.bundle, md: options.md ?? (template.format === "markdown" ? true : undefined) };
  }
  const markdown = Boolean(options.md) || (options.o?.endsWith(".md") ?? false);
  if (options.bundle && markdown) {
    throw new Error("--bundle requires HTML output; omit --md and use an .html output path");
  }
  if (options.compare && !options.bundle) throw new Error("--compare requires --bundle");
  const title = reportTitle(options.title, files);
  let content: string;
  if (options.bundle) {
    const result = await readLogFiles(files, { exclude: options.exclude });
    const entries = result.entries.filter(makeFilter(options));
    let comparison: ReportComparison | undefined;
    if (options.compare) {
      const before = (await readLogFiles([options.compare], { exclude: options.exclude })).entries.filter(makeFilter(options));
      const summary = (items: typeof entries) => ({ lines: items.length, errors: items.filter(e => e.level === "ERROR").length,
        errorRate: items.length ? items.filter(e => e.level === "ERROR").length / items.length : null,
        p95Ms: performanceSummary(items).latency.p95 });
      comparison = { title: options.compare, baseline: summary(before), current: summary(entries) };
    }
    content = renderReportBundle(title, summarizeStats(entries, options), entries, comparison);
  } else {
    const report = options.stream ? await computeStreamStats(files, options) : await computeStats(files, options);
    content = markdown ? renderMarkdownReport(title, report) : renderHtmlReport(title, report);
  }

  if (!options.o) {
    process.stdout.write(content);
    return;
  }
  await mkdir(dirname(options.o), { recursive: true });
  await writeFile(options.o, content, "utf8");
  console.log(chalk.green(`✓ wrote ${options.o} (${content.length} bytes)`));
}

export function registerReportCommand(program: Command): void {
  program
    .command("report")
    .description("Generate a self-contained HTML or Markdown report")
    .argument("<files...>", 'log file paths or glob patterns; "-" for stdin')
    .option("-o <path>", "output file (default: stdout)")
    .option("--template <path>", "JSON report template")
    .option("--title <title>", "report title with {sources} and {date} placeholders")
    .option("--bundle", "include an activity chart and recent entries in HTML")
    .option("--compare <file>", "include baseline comparison metrics in a bundle report")
    .option("--md", "render Markdown instead of HTML")
    .option("--level <levels>", 'filter by level(s), e.g. "error,warn"')
    .option("--since <when>", 'only include entries after this time ("30s", "2h", ISO date)')
    .option("--after <when>", 'window lower bound ("30s", "2h", ISO date)')
    .option("--before <when>", 'window upper bound ("30s", "2h", ISO date)')
    .option("--top <n>", "max message groups to show (default 10)")
    .option("--stream", "generate the summary with bounded memory and approximate groups")
    .option("--exclude <glob>", "exclude matching input files; repeat or comma-separate", collect, [])
    .action(async (files: string[], options: ReportCommandOptions) => {
      try {
        await reportCommand(files, options);
      } catch (error) {
        console.error(chalk.red(`error:`), error instanceof Error ? error.message : error);
        process.exitCode = 1;
      }
    });
}

function collect(value: string, previous: string[]): string[] {
  previous.push(value);
  return previous;
}
