import type { Command } from "commander";
import { readLogFiles } from "../reader.js";
import { calculateSloBurn, streamSloBurn } from "../analysis/slo.js";
import { makeFilter, parseDurationMs, type LevelFilterOptions } from "../filter.js";

export function registerSloCommand(program: Command) {
  program.command("slo").description("Calculate error budget burn for timestamped logs")
    .argument("<files...>").requiredOption("--target <percent>", "availability target, such as 99.9")
    .option("--window <duration>", "burn window; repeat for multiple windows", collect, ["1h", "6h"])
    .option("--stream", "scan sources twice with bounded memory")
    .option("--level <levels>").option("--where <query>").option("--grep <pattern>").option("--after <when>").option("--before <when>")
    .option("--json", "print JSON")
    .action(async (files: string[], options: LevelFilterOptions & { target: string; window: string[]; stream?: boolean; json?: boolean }) => {
      try {
        const target = Number(options.target);
        const windows = options.window.map(value => {
          const parsed = parseDurationMs(value);
          if (!parsed) throw new Error(`invalid SLO window: ${value}`);
          return parsed;
        });
        const matches = makeFilter(options);
        const rows = options.stream
          ? await streamSloBurn(files, target, windows, matches)
          : calculateSloBurn((await readLogFiles(files)).entries.filter(matches), target, windows);
        if (options.json) console.log(JSON.stringify(rows, null, 2));
        else {
          console.log(`SLO target ${target}% · allowed error rate ${((100 - target)).toFixed(3)}%`);
          console.log("window\trequests\terrors\terror %\tbudget burn\tstatus");
          for (const row of rows) console.log([options.window[rows.indexOf(row)], row.total, row.bad,
            (row.observedErrorRate * 100).toFixed(3), `${row.burnRate.toFixed(2)}x`, row.status].join("\t"));
        }
      } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
    });
}

function collect(value: string, previous: string[]): string[] { previous.push(value); return previous; }
