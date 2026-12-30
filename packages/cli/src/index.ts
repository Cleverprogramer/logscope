#!/usr/bin/env bun
import { Command } from "commander";
import { getConfig } from "./config.js";
import { setDisplayTimeZone } from "./time-display.js";
import { registerDashboardCommand } from "./commands/dashboard.js";
import { registerReadCommand } from "./commands/read.js";
import { registerStatsCommand } from "./commands/stats.js";
import { registerTailCommand } from "./commands/tail.js";
import { registerWatchCommand } from "./commands/watch.js";
import { registerGapsCommand } from "./commands/gaps.js";
import { registerSpikesCommand } from "./commands/spikes.js";
import { registerLatencyCommand } from "./commands/latency.js";
import { registerAdviseCommand } from "./commands/advise.js";
import { registerExplainCommand } from "./commands/explain.js";
import { registerDiffCommand } from "./commands/diff.js";
import { registerCompletionCommand } from "./commands/completion.js";
import { registerServeCommand } from "./commands/serve.js";
import { registerReportCommand } from "./commands/report-cli.js";
import { registerCorrelateCommand } from "./commands/correlate.js";
import { registerHeatmapCommand } from "./commands/heatmap.js";
import { registerBriefCommand } from "./commands/brief.js";
import { registerTraceCommand } from "./commands/trace.js";
import { registerMetricsCommand } from "./commands/metrics.js";

import { registerBaselineCommand } from "./commands/baseline.js";

import { registerWorkspaceCommand } from "./commands/workspace.js";

import { registerBudgetCommand } from "./commands/budget.js";

import { registerServicesCommand } from "./commands/services.js";

import { registerScanCommand } from "./commands/scan.js";

import { registerSchemaCommand } from "./commands/schema.js";

import { registerAnnotationCommand } from "./commands/annotation.js";

import { registerExportCommand } from "./commands/export.js";

import { registerRegressionCommand } from "./commands/regression.js";

import { registerPresetCommand } from "./commands/preset.js";
import { DEFAULT_PRESETS_FILE, getPreset } from "./presets.js";
import { setDefaultFormat } from "./parser/index.js";

import { registerDoctorCommand } from "./commands/doctor.js";
import { registerRoutesCommand } from "./commands/routes.js";
import { registerSloCommand } from "./commands/slo.js";
import { registerAlertsCommand } from "./commands/alerts.js";
import { registerServiceSpikesCommand } from "./commands/service-spikes.js";
import { registerReleaseCompareCommand } from "./commands/release-compare.js";
import { registerSpansCommand } from "./commands/spans.js";
import { registerFlowCommand } from "./commands/flow.js";
import { registerSourceCommand } from "./commands/source.js";
import { registerTimeseriesCommand } from "./commands/timeseries.js";
import { registerTimelineCommand } from "./commands/timeline.js";
import { registerQueryCommand } from "./commands/query.js";
import { registerSnapshotCommand } from "./commands/snapshot.js";
import { registerTrendsCommand } from "./commands/trends.js";
import { registerBatchCommand } from "./commands/batch.js";
import { registerRotationCommand } from "./commands/rotation.js";
import { registerBookmarkCommand } from "./commands/bookmark.js";
import { registerExploreCommands } from "./commands/explore.js";

const program = new Command();

program
  .name("logscope")
  .description("Terminal-based log analysis & observability toolkit")
  .version("0.1.0")
  .option("--preset <name>", "use a saved parser preset")
  .option("--presets-file <path>", "parser presets file", DEFAULT_PRESETS_FILE)
  .option("--timezone <zone>", "IANA timezone for displayed timestamps")
  .hook("preAction", async (root) => {
    const options = root.opts<{ preset?: string; presetsFile: string; timezone?: string }>();
    setDisplayTimeZone(options.timezone ?? getConfig().tz);
    if (options.preset) setDefaultFormat(await getPreset(options.presetsFile, options.preset));
  });

registerReadCommand(program);
registerTailCommand(program);
registerStatsCommand(program);
registerWatchCommand(program);
registerGapsCommand(program);
registerSpikesCommand(program);
registerLatencyCommand(program);
registerAdviseCommand(program);
registerExplainCommand(program);
registerDiffCommand(program);
registerCompletionCommand(program);
registerServeCommand(program);
registerReportCommand(program);
registerCorrelateCommand(program);
registerHeatmapCommand(program);
registerBriefCommand(program);
registerTraceCommand(program);
registerMetricsCommand(program);
registerBaselineCommand(program);
registerBudgetCommand(program);
registerServicesCommand(program);
registerScanCommand(program);
registerSchemaCommand(program);
registerAnnotationCommand(program);
registerExportCommand(program);
registerRegressionCommand(program);
registerPresetCommand(program);
registerDoctorCommand(program);
registerRoutesCommand(program);
registerSloCommand(program);
registerAlertsCommand(program);
registerServiceSpikesCommand(program);
registerReleaseCompareCommand(program);
registerSpansCommand(program);
registerFlowCommand(program);
registerSourceCommand(program);
registerTimeseriesCommand(program);
registerTimelineCommand(program);
registerQueryCommand(program);
registerSnapshotCommand(program);
registerTrendsCommand(program);
registerBatchCommand(program);
registerRotationCommand(program);
registerBookmarkCommand(program);
registerExploreCommands(program);
registerWorkspaceCommand(program);
registerDashboardCommand(program);

program.parseAsync(process.argv).catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
