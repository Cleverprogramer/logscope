#!/usr/bin/env bun
import { Command } from "commander";
import { loadConfig } from "./config.js";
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

const program = new Command();

program
  .name("logscope")
  .description("Terminal-based log analysis & observability toolkit")
  .version("0.1.0");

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
registerWorkspaceCommand(program);
registerDashboardCommand(program);

program.parse(process.argv);
