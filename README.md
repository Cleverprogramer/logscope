# logscope

`logscope` is a terminal-first log analysis and observability toolkit. It
turns noisy plain-text or JSONL logs into searchable entries, grouped errors,
rates, latency percentiles, anomaly reports, and a live dashboard — entirely
offline and without a hosted service.

## Quickstart

The repository includes a runnable log file, so a fresh checkout can produce
useful output in a few seconds:

```bash
git clone https://github.com/Cleverprogramer/logscope.git
cd logscope
bun install
bun run dev -- read sample.log --top 5
```

The same fixture works with the live dashboard:

```bash
bun run dev -- dashboard sample.log --theme nord --icons --banner
```

For a standalone executable, compile once and run the same commands without a
Bun runtime:

```bash
cd packages/cli
bun run compile
./dist/logscope stats ../../sample.log --json
```

The npm CLI package requires Bun because it uses Bun runtime APIs. Its
installation steps and examples are in the [CLI package README](packages/cli/README.md).

The root `sample.log` is a copy of `samples/sample.log` kept for backwards
compatibility with tests and scripts. It deliberately mixes plain text and
JSONL, repeats error groups, includes a duration, and contains one malformed
line so the parser behavior is visible immediately.

The examples below use `logscope`. When running from source, prefix the
command with `bun run dev --`.

## See it in action

![Animated logscope dashboard walkthrough showing grouped errors, searchable entries, Nord theme, icons, and alert editing](docs/assets/dashboard-demo.gif)

The demo is a silent, looping overview of the dashboard using the checked-in
sample log. If animation is unavailable, the complete [dashboard control
reference](#dashboard) describes the same workflow. Maintainers can rebuild
the asset with `bun run demo:gif`.

## Command reference

| Command | What it does | Example |
| --- | --- | --- |
| `read` | Parse files, globs, or stdin and print entries | `logscope read app.log --level error` |
| `timeline` | Merge entries in timestamp order | `logscope timeline 'logs/*.log' --out jsonl` |
| `query` | Manage reusable structured filters | `logscope query save errors 'level = error'` |
| `snapshot` | Capture and reopen incident investigations | `logscope snapshot show incident.json` |
| `bookmark` | List or remove saved dashboard entries | `logscope bookmark list` |
| `trends` | Compare daily or weekly performance | `logscope trends app.log --period week --json` |
| `batch` | Run analyses from a jobs file | `logscope batch jobs.json` |
| `rotation` | Summarize numbered log rotations | `logscope rotation app.log --json` |
| `pivot` | Count combinations of two fields | `logscope pivot app.log --row level --column service` |
| `sample` | Select a reproducible sample | `logscope sample app.log --count 20 --seed 42` |
| `quality` | Inspect timestamp and parsing quality | `logscope quality app.log` |
| `fields` | Profile metadata coverage and values | `logscope fields app.log` |
| `compare-windows` | Compare two time windows | `logscope compare-windows --help` |
| `tail` | Follow one file as lines arrive | `logscope tail app.log --alert-rate 10` |
| `stats` | Print totals, levels, and top groups once | `logscope stats app.log --json` |
| `dashboard` | Open the interactive live terminal UI | `logscope dashboard app.log --theme nord` |
| `correlate` | Measure whether one pattern precedes another | `logscope correlate app.log --before retry --after timeout` |
| `watch` | Re-render stats on an interval | `logscope watch app.log --interval 5` |
| `gaps` | Find silent periods in timestamped logs | `logscope gaps app.log --min-gap 10m` |
| `spikes` | Detect statistical level-rate anomalies | `logscope spikes app.log --bucket 5m` |
| `heatmap` | Plot activity over time as per-bucket bars | `logscope heatmap app.log --bucket 1m` |
| `brief` | One-shot executive digest for incidents | `logscope brief app.log --json` |
| `trace` | Follow one request across interleaved lines | `logscope trace app.log --min-events 2` |
| `latency` | Extract durations and calculate p50/p95/p99 | `logscope latency app.log` |
| `advise` | Match frequent errors against offline rules | `logscope advise app.log --top 5` |
| `explain` | Show lines surrounding matching entries | `logscope explain app.log --before 5 --after 3` |
| `diff` | Compare message groups across two files | `logscope diff before.log after.log` |
| `completion` | Emit bash, zsh, or fish completions | `logscope completion zsh` |
| `serve` | Accept HTTP log posts and append them to a file | `logscope serve --port 7600 --out ingest.log` |
| `report` | Write a self-contained HTML or Markdown report | `logscope report app.log -o report.html` |
| `metrics` | Emit the stats report as Prometheus text format | `logscope metrics app.log` |
| `doctor` | Diagnose detected formats and unparsed lines | `logscope doctor app.log` |
| `routes` | Summarize request volume, errors, and latency per route | `logscope routes app.log --json` |
| `slo` | Calculate error budget burn across time windows | `logscope slo app.log --target 99.9` |
| `alerts check` | Evaluate JSON-configured alert rules | `logscope alerts check app.log --rules alerts.json` |
| `service-spikes` | Find error bursts independently by service | `logscope service-spikes app.log` |
| `release-compare` | Compare performance by release metadata | `logscope release-compare app.log` |
| `spans` / `flow` | Inspect OpenTelemetry spans and cross-service edges | `logscope flow app.log` |
| `source` | Stream Kubernetes or systemd journal logs | `logscope source journal --unit api.service -f` |

All file-taking commands accept multiple paths and shell globs where shown;
`-` reads stdin. File-based commands accept repeated or
comma-separated `--exclude <glob>` patterns, matching either the expanded path
or its basename. Input files can mix plain-text and JSONL records. Unparseable
lines are retained as `UNKNOWN` entries so one bad line never aborts a run.
Docker `json-file` envelopes (`log`, `stream`, and `time`) are unwrapped as
log entries while preserving stream and container metadata.

## Parsing and filtering

### `read` — inspect entries

```bash
logscope read app.log
logscope read logs/*.log --exclude '*debug*' --level error,warn --grep 'database|timeout' --since 2h
cat app.log | logscope read - --out jsonl > entries.ndjson
logscope read app.log --tz America/New_York --time-format 'HH:mm:ss.SSS'
logscope read app.log --format '{timestamp} [{level}] {message}'
logscope export app.log --format jsonl --fields timestamp,level,message,metadata.service
```

Use `--quiet` to hide the summary and `--top 20` to change the number of
message groups shown. Human output supports `--compact` (minimal one-line
entries) and `--verbose` (metadata on a following line); these modes cannot be
combined. `--ascii` replaces Unicode markers for restricted terminals, and
`--icons` adds severity symbols while keeping the textual level visible.

`--out jsonl` emits one JSON object per entry without color or decoration,
which makes it safe to pipe into `jq`, another process, or a file.

Structured `--where` filters support comparisons, `AND`/`OR`/`NOT`, regex
matching, field presence, membership, and string containment:

```bash
logscope read app.log --where 'service.name exists AND status in (200, 201)'
logscope read app.log --where 'message contains timeout AND status not in (200, 204)'
```

### `tail` — follow a live file

```bash
logscope tail app.log -n 50
logscope tail app.log --poll-ms 500 --alert-rate 10 --notify
logscope tail app.log --compact --icons --out jsonl
```

`tail` detects truncation and rotation. `--alert-rate N` watches a rolling
60-second error window; `--notify` sends an operating-system notification when
the threshold fires.

## Analysis commands

### `stats` and `watch`

```bash
logscope stats app.log --level error --since 24h --top 10
logscope stats logs/*.log --json | jq '.levels'
logscope watch logs/*.log --interval 2 --top 8
```

`watch` repeatedly recomputes the same summary. Both commands support level
and time filters; `stats --json` is intended for scripts.

### Time windows — `--after` and `--before`

`read`, `stats`, `watch`, `latency`, `brief`, and `report` accept `--after`
and `--before` to slice an incident window out of longer-lived logs. Both
flags accept relative durations (measured back from now) or absolute ISO
dates, and bounds are inclusive:

```bash
logscope read app.log --after 2026-08-20T09:03:00Z --before 2026-08-20T09:40:00Z
logscope stats app.log --after 30m --before 5m --json
```

Entries without a parseable timestamp never survive a time window.
`--since <when>` remains a shorthand for `--after <when>` alone.

### `correlate` — sequence correlation

Measure how often a matching event is followed by another event within a
bounded window. Each preceding event is counted at most once.

```bash
logscope correlate app.log \
  --before 'WARN.*retry' --after 'ERROR.*timeout' --window 5m
logscope correlate logs/*.log --before 'retry' --after 'timeout' --json
```

The report includes matching counts, the number of successful pairs, and the
pairing rate. Matching is regex-based and works offline.

### `gaps`, `spikes`, and `latency`

```bash
logscope gaps app.log --min-gap 5m
logscope spikes app.log --bucket 1m --sensitivity 3 --level error
logscope latency app.log --level warn,error --grep 'duration|latency'
```

`gaps` requires timestamps and reports periods with no entries. `spikes` uses a
robust z-score over time buckets, so it is statistical rather than AI-based.
`latency` recognizes common duration forms such as `123ms`, `2.4s`, and
`duration=850ms`, then prints p50, p95, and p99 values.

### `heatmap` — activity over time

```bash
logscope heatmap app.log --bucket 1m
logscope heatmap logs/*.log --bucket 5m --ascii
logscope heatmap app.log --json | jq '.buckets | map(.total)'
```

Each row is one time bucket with a bar scaled to the busiest bucket, the
entry count, and an error/warn breakdown. Silent buckets stay in the grid,
so outages show up as empty rows instead of disappearing. `--json` emits
the raw per-bucket counts for scripting, and `--ascii` keeps restricted
terminals happy.

### `brief` — one-shot incident digest

```bash
logscope brief app.log
logscope brief app.log --after 2026-08-20T09:03:00Z --before 2026-08-20T09:40:00Z
logscope brief logs/*.log --top 5 --markdown
logscope brief app.log --severity-critical 0.25 --severity-elevated 0.05 --json
```

`brief` composes the offline analysis primitives into a single executive
summary: a severity tier (`critical` >10% errors, `elevated` >2%), totals
and covered time span with an entries-per-minute rate, the top normalized
error groups, latency percentiles extracted from message durations, the
longest silence, and any statistical error-rate spike. It answers "what
happened here?" in one command — `--markdown` produces a Slack/Jira-friendly
incident table, `--json` feeds scripts and bots, and `--after`/`--before`
bound the digest to the exact incident window.

### `trace` — follow one request

```bash
logscope trace app.log --min-events 2
logscope trace app.log --id 'session=([\w-]+)' --limit 5 --json
logscope trace app.log --aggregate --limit 10
```

`trace` extracts correlation IDs from log lines — `request_id=…`,
`traceId=…`, UUIDs, long hex hashes, or `[bracket-tokens]` — and prints one
timeline per ID ordered by timestamp, with the event count, span, and level
breakdown. Pass `--id <regex>` when your app uses its own format (the first
capture group wins), and `--min-events` to hide single-line noise. With
`--aggregate`, timelines collapse into a span distribution (p50/p95/max)
plus a slowest-first ranking table, so outliers surface without scrolling.

### `advise`, `explain`, and `diff`

```bash
logscope advise app.log --top 10
logscope explain app.log --level error --before 10 --after 2
logscope explain app.log --grep 'payment failed' --before 5 --after 5
logscope explain app.log --where 'service.name = api AND status >= 500' --before 5 --after 2
logscope diff deploy-before.log deploy-after.log --level error
```

`advise` uses the bundled offline known-error rules table. `explain` adds raw
context around matching entries. `diff` highlights groups that are new,
removed, or changed between two snapshots.

## Dashboard

```bash
logscope dashboard app.log --theme dracula --icons --banner
logscope dashboard app.log --level error --grep 'payment'
logscope dashboard 'logs/*.log' --exclude '*debug*' --max-entries 5000
```

### Investigation timelines, queries, and snapshots

```bash
logscope query save api-errors 'level = error AND service.name = api'
logscope timeline 'logs/*.log' --query api-errors --after 2026-08-20 --out jsonl
logscope read app.log --query api-errors --where 'message contains timeout'
logscope dashboard app.log --query api-errors
logscope snapshot create incident.json 'logs/*.log' --query api-errors --name 'API incident'
logscope snapshot show incident.json --markdown
logscope snapshot show incident.json --json --entries
```

`timeline` sorts timestamped entries across sources, keeping equal timestamps
in input order. Untimed entries follow the timed entries. Use `--newest-first`
to reverse the timed order. JSONL includes the source path and original line
number. Timeline commands load the selected inputs into memory.

Named queries use the same expression syntax as `--where`. When both are
provided, both filters must match. Queries live in `.logscope-queries.json`
in the current directory by default. Use `--file` with `query` commands or
`--queries-file` with the reading commands to select another file. Run
`logscope query list`, `show <name>`, or `remove <name>` to manage them.
Saving an existing name requires `--replace`.

Snapshots save the filtered entries, filter settings, and brief findings in a
new JSON file. They can be reopened after the source logs change or disappear.
The file contains the captured log content, so handle it like the source logs.
Use `--json` for findings and capture details, and add `--entries` to include
the entries. Existing files are never overwritten.

### Comparing and reporting investigations

```bash
logscope snapshot compare before.json after.json --json
logscope trends 'logs/*.log' --period week
logscope flow app.log --diagram mermaid > services.mmd
logscope flow app.log --diagram dot > services.dot
logscope report app.log --template daily-report.json -o daily.md
logscope batch jobs.json
logscope rotation app.log
```

Snapshot comparisons include changes in totals, error rate, p95 latency, and
message groups. Trends use UTC calendar days or weeks starting Monday and omit
empty periods. Changes compare each period with the previous populated period.
Service diagrams use observed parent and child spans. Edge labels count traces.

Report templates are JSON files with optional `title`, `format` (`html` or
`markdown`), `top`, and `bundle` fields. Titles accept `{date}` and
`{sources}`. Explicit command options take precedence. HTML bundles require
HTML output.

```json
{"title":"Daily report {date}","format":"markdown","top":5}
```

Batch jobs support `stats`, `brief`, and `trends`. File paths and globs are
relative to the jobs file. Each job can include `filters` with `level`,
`grep`, `where`, `since`, `after`, or `before`. Results are JSON, and a
failed job makes the command exit with status 1.

```json
{"jobs":[
  {"name":"overview","kind":"stats","files":["app.log"]},
  {"name":"weekly","kind":"trends","period":"week","files":["logs/*.log"]}
]}
```

`rotation` discovers numbered files such as `app.log.1` and
`app.log.2.gz`. It reports time gaps, overlaps as negative gaps, and missing
generation counts. Files without timestamps have unknown gaps.

### Exploring large logs

```bash
logscope snapshot open incident.json --speed 8
logscope timeline a.log b.log --stream --out jsonl
logscope pivot app.log --row level --column service
logscope sample app.log --count 20 --seed 42 > sample.jsonl
logscope quality 'logs/*.log'
logscope fields app.log --max-values 10
logscope query test api-errors app.log --limit 3
logscope latency app.log --histogram 10,50,100,500 --json
logscope bookmark export --format csv > bookmarks.csv
logscope compare-windows app.log \
  --baseline-start 2026-08-20T00:00:00Z --baseline-end 2026-08-21T00:00:00Z \
  --current-start 2026-08-21T00:00:00Z --current-end 2026-08-22T00:00:00Z
```

Snapshot playback uses the captured entries and dashboard controls. Streaming
timelines merge up to 256 sources with one buffered entry per source. Each
source must already be in timestamp order, with untimed entries at the end.
An ordering error can occur after earlier rows have been printed. Use the
regular timeline command for unsorted inputs.

Pivot fields can be entry fields such as `level` or metadata paths such as
`service.name`. The command stops if `--max-cells` is exceeded. Sampling
uses a seeded reservoir and returns entries in input order. Quality reports
count timestamp reversals and consecutive duplicate raw lines per source.
Field profiles show coverage, types, and counts for the first distinct values
retained per field. The `truncated` flag indicates additional values exist.

Window comparisons use inclusive starts and exclusive ends. Windows must be
ordered and cannot overlap. Latency percentiles in this command are
approximate. Histogram bounds are inclusive upper limits in milliseconds,
followed by an overflow bucket.

The dashboard shows summary boxes, a rate sparkline, ranked groups, and (when
enabled) an entry browser. Keyboard controls:

| Key | Action |
| --- | --- |
| `q` | Quit |
| `↑` / `↓` | Select a group or scroll entries |
| `Enter` | Expand the selected group |
| `e` | Toggle the entry browser |
| `/` | Search levels and messages, then `Enter` to apply |
| `n` / `N` | Move to the next or previous matching row in the entry browser |
| `:` | Edit a structured filter, with Tab to accept a suggestion |
| `b` | Toggle a bookmark for the selected entry |
| `a` | Cycle the live error alert threshold |
| `Esc` | Close search or return from a detail view |

Mouse click selects or expands a group, and the wheel scrolls the current
list. SGR mouse support is enabled only while the dashboard is running.
Search highlights matching text in the entry browser. Press `e` to open the
browser or `/` to search it directly.
Press Enter to apply a structured filter or Escape to cancel. Submit an empty
filter to clear it. Bookmarks are stored in `.logscope-bookmarks.json` by
default. Use `--bookmarks-file` to choose another file, and `logscope bookmark
list` or `logscope bookmark remove <id>` to manage saved entries.

### Themes and display options

Built-in themes are `default`, `dracula`, `solarized`, `monokai`, and `nord`:

```bash
logscope dashboard app.log --theme solarized
logscope dashboard app.log --ascii       # ASCII-only borders and markers
logscope dashboard app.log --icons       # severity symbols beside levels
```

`--banner` prints a compact startup banner. Dashboard panels can be hidden or
reordered through `.logscoperc` (see configuration below).
`--max-entries` defaults to 10,000 and keeps only the newest matching entries
in dashboard state. Panel totals and rates use that retained window. Dashboard
inputs also support repeated or comma-separated `--exclude` patterns.

## Investigation workflows

```bash
# Replay historical entries at 4× speed
logscope dashboard app.log --replay --speed 4

# Follow several files, with source labels in the entry browser
logscope dashboard 'logs/*.log' worker.log

# Compare the latest hour with the preceding hour
logscope baseline app.log --window 1h --json

# Plot request events on an elapsed-time axis
logscope trace app.log --waterfall
logscope trace huge.log --stream --max-traces 20000 --events 5 --aggregate
logscope correlate app.log --before 'WARN retry' --after 'INFO recovered' --by request.id
logscope correlate app.log --before 'WARN retry' --after 'INFO recovered' --max-pairs 100

# Save and reopen a dashboard configuration
logscope workspace save morning.json 'logs/*.log' --level error,warn --panels stats,groups,entries
logscope workspace open morning.json

# Export a self-contained HTML chart and recent entries
logscope report app.log --bundle -o incident.html
```

In the dashboard, press `f` to browse metadata fields, select a value with
Enter, and press `c` in the field menu to clear the filter. Replay supports
Space to pause or restart and `+` / `-` to change speed. Untimed entries
appear at the end of replay. Baseline windows are anchored to the latest
timestamp in the input.

## Performance and large logs

```bash
# Check budgets. Exit 1 means a budget failed, 2 means invalid input or too few samples.
logscope budget app.log --p95-ms 250 --error-percent 2 --min-samples 20 --json

# Compare services using the service, service.name, app or application metadata.
logscope services 'logs/*.jsonl' --json
logscope services app.log --field deployment.service

# Compare two releases. Latency uses relative percent and errors use percentage points.
logscope regression before.log after.log --p95-increase 20 --error-increase 1 --json
logscope regression before.log after.log --by service --p95-increase 20 --json
logscope regression before.log after.log --by route --error-increase 1 --json

# Stream large files with bounded memory. Group counts are estimates with an error bound.
logscope scan huge.log.gz --groups 100 --level error --grep timeout --after 2026-01-01 --exclude "*debug*" --json

# Inspect metadata types and compare with a previous version.
logscope schema after.jsonl --against before.jsonl --json
logscope schema after.jsonl --against before.jsonl --fail-on breaking
logscope schema app.jsonl --require-field /service/name --forbid-field /token
logscope doctor 'logs/*.log' --stream --samples 3 --json

# Export filtered entries or grouped summaries.
logscope export app.log --level error --fields timestamp,level,message,metadata.service -o errors.csv
logscope export app.log --kind services > services.csv
logscope export huge.log --stream --fields timestamp,level,message > entries.csv
logscope export huge.log --kind groups --stream --max-groups 200 > groups.csv
logscope export huge.log --kind services --stream --max-services 500 > services.csv

# Build fixed time buckets for dashboard or incident tooling.
logscope timeseries huge.log --interval 5m --stream --json
logscope timeseries huge.log --interval 5m --by service --stream --json
logscope routes 'logs/*.jsonl' --stream --exclude '*debug*' --json
```

Budget and regression checks use one duration per entry, preferring numeric
`duration_ms`, `durationMs`, `latency_ms` or `latencyMs` metadata and then the first
duration in the message. Error rates use all entries, including unparsed lines, as the denominator.
Regression returns 1 for a regression and 2 for insufficient data or invalid
input. Use `--no-latency` or `--no-errors` to skip a regression check.

`scan` supports plain text, gzip, streaming zstd through the zstd command line tool, and stdin. It caps physical lines and tracks
at most `--groups` message signatures. Its group counts are upper estimates,
with `error` giving the maximum overcount.
Schema paths use JSON Pointer escaping and inspect metadata up to five levels.
Schema comparisons can use `--fail-on breaking` (removed fields or type
changes), `--fail-on any`, or a comma-separated set of `added`, `removed`,
`type-change`, and `missing-rate` rules. Repeat `--require-field` and
`--forbid-field` with JSON Pointer paths to validate a log contract without a
baseline. A failing gate exits with status 1.
`stats`, `report`, `budget`, `baseline`, `routes`, `services`, `slo`,
`service-spikes`, `alerts check`, and entry CSV export also accept `--stream`.
`baseline`, `slo`, and streamed alert checks scan their inputs twice, so pass
files instead of `-` when using those commands with `--stream`.
Streaming latency percentiles are approximate; route, time-bucket, and anomaly
aggregation stop at their configured cardinality caps.

## Replay annotations and parser presets

```bash
logscope annotation add events.json 2026-01-01T10:00:00Z "Release deployed"
logscope annotation list events.json
logscope dashboard app.log --replay --annotations events.json
logscope annotation remove events.json 00000000-0000-0000-0000-000000000000

logscope preset save myapp --format '{timestamp} [{level}] {message}'
logscope preset list
logscope --preset myapp read app.log --out jsonl
logscope --preset myapp scan app.log --json
```

Presets are stored in `.logscope-presets.json` in the current directory.
Use `--file` on preset commands and `--presets-file` when selecting a preset
to use another location. Saving an existing name requires `--replace`.
An explicit `read --format` takes precedence over the selected preset.

Three parser packs are built in: `iso-level`, `bracket-level`, and `logfmt`.
Run `logscope preset list` to see built-ins and saved formats. A saved preset
cannot shadow a built-in unless `--replace` is supplied.

## Operational analysis and integrations

`doctor` reports the detected format, parse coverage, and representative lines
for each input. `read --redact` and `export --redact` mask common credential
assignments, bearer tokens, and email addresses in rendered output; source
entries remain intact for analysis.

Service names can be consolidated with a JSON mapping file:

```json
{"api-v1":"api", "api-v2":"api", "worker-prod":"worker"}
```

```bash
logscope services app.log --map service-map.json --json
logscope routes app.log --json
logscope routes app.log --by-service --by-status --json
logscope slo app.log --target 99.9 --window 1h --window 6h --json
logscope slo app.log --latency-target 99.9 --latency-threshold-ms 250 --window 1h --json
logscope baseline app.log --window 1h --same-time 7 --json
logscope release-compare app.log --field deployment.version --json
```

SLO burn is the observed error rate divided by the allowed error rate. The
default status bands are `alert` at 6× burn and `page` at 14.4×. Time-aware
baseline windows use matching UTC time slices from prior days.

Alert rules are a JSON array with a metric (`errors`, `errorRate`, or `p95Ms`),
a threshold, and a duration window. Optional `level` and `contains` fields
and the same structured `where` syntax used by CLI filters restrict which
entries are examined:

```json
[{"name":"api 5xx", "metric":"errors", "threshold":10, "window":"5m", "where":"service.name = api AND status >= 500"}]
```

```bash
logscope alerts check app.log --rules alerts.json --fail-on-alert
logscope alerts check app.log --rules alerts.json --webhook https://example.test/alerts
logscope alerts check app.log --rules alerts.json --webhook https://example.test/alerts --silence "slow requests"
logscope tail app.log --rules alerts.json --dedupe-window 2m --webhook https://example.test/alerts
logscope dashboard app.log --rules alerts.json
logscope service-spikes app.log --bucket 1m --level error --json
```

Tail and dashboard evaluate the same rolling alert rules as new entries arrive.
Webhook delivery posts triggered rule results as JSON and retries network
failures, HTTP 429, and server errors up to three attempts. `Retry-After` is
honored within a two-second cap; ordinary client errors fail immediately.
`tail --silence` and
`tail --dedupe-window` suppress repeated notifications per rule; a rule can
also define its own `cooldown` duration. Service-spike confidence is a
heuristic based on robust-score strength and the number of baseline buckets.

`spans` reads `trace_id`, `span_id`, and `parent_span_id` metadata, with
optional `duration_ms` or start/end timestamps. It also reports the estimated
critical path from the span tree and flags incomplete timing data. `flow` aggregates parent-child
edges where the service name changes. The source adapters stream output and
can be piped into the normal parser:

```bash
logscope source kubernetes --pod api-0 -n prod -f | logscope read -
logscope source journal --unit api.service --since "1 hour ago" -f | logscope read -
```

The dashboard's `services` panel compares per-service traffic, errors, error
rate, and p95 latency. HTML bundles can include a baseline comparison with
`report current.log --bundle --compare before.log -o report.html`.

The local composite GitHub Action at `.github/actions/logscope-budget` runs
the regression CLI against two log captures. See
[`examples/logscope-budget.yml`](examples/logscope-budget.yml) for an example;
the workflow must create or download both captures before invoking the action.

## Reports and integrations

### `report` — shareable output

```bash
logscope report app.log -o report.html
logscope report logs/*.log --md -o report.md
logscope report app.log --level error --since 7d --top 20
logscope report current.log --bundle --compare before.log -o report.html
```

Without `-o`, the generated document is written to stdout. HTML reports are
self-contained; Markdown output is convenient for tickets and code review.

### `serve` — HTTP ingest

```bash
logscope serve --port 7600 --out ingest.log
curl -X POST --data-binary @app.log http://127.0.0.1:7600/logs
curl http://127.0.0.1:7600/healthz
curl http://127.0.0.1:7600/metrics
logscope serve --port 7600 --out ingest.log --max-bytes 4194304 --token "$LOGS_TOKEN"
curl -H "Authorization: Bearer $LOGS_TOKEN" --data-binary @app.log http://127.0.0.1:7600/logs
logscope dashboard ingest.log
```

`POST /logs` appends the request body verbatim (adding a final newline when
needed). `GET /healthz` returns `ok`. `GET /metrics` exposes request, accepted
post, byte, and line counters in Prometheus text format; other routes return
404. Request bodies are capped at 1 MiB by default and `--max-bytes` changes
that limit. When `--token` is set, `/logs` and `/metrics` require a matching
Bearer token; `/healthz` remains public.

### `metrics` — Prometheus export

```bash
logscope metrics app.log
logscope metrics logs/*.log --level error,warn --prefix myapp \
  | curl --data-binary @- http://pushgateway:9091/metrics/job/logscope
```

Emits the same data as `stats --json` in Prometheus text format (0.0.4):
`*_lines_total` and `*_unparsed_lines_total` counters, per-level
`*_level_total` counters, `*_first_timestamp_seconds` /
`*_last_timestamp_seconds` / `*_span_seconds` gauges, and labeled
`*_group_total` samples for the top message groups. `--prefix` namespaces
the metric names for multi-source setups.

### `completion` — shell integration

```bash
logscope completion bash > ~/.local/share/bash-completion/completions/logscope
logscope completion zsh > ~/.zfunc/_logscope
logscope completion fish > ~/.config/fish/completions/logscope.fish
```

Source the generated file or restart your shell to activate completions.

## Configuration

Create `.logscoperc` in the working directory (or in your home directory for
user-wide defaults). A working example:

```json
{
  "level": "error,warn",
  "since": "24h",
  "top": "10",
  "tz": "UTC",
  "theme": "nord",
  "timeFormat": "HH:mm:ss.SSS",
  "severity": {
    "critical": 0.25,
    "elevated": 0.05
  },
  "colors": {
    "error": "red",
    "warn": "yellow",
    "accent": "cyan",
    "border": "blue"
  },
  "dashboard": {
      "panels": ["stats", "rate", "services", "groups", "entries"]
  }
}
```

Supported panel names are `stats`, `rate`, `services`, `groups`, and `entries`. Explicit
CLI flags always override configuration. Invalid JSON, unknown themes, or
duplicate/unknown panel names fail fast with a useful error.

The `brief` severity cutoffs default to `critical` above 10% errors and
`elevated` above 2%. Set `severity.critical` / `severity.elevated` in
`.logscoperc` (fractions of total lines between 0 and 1), or override a single
run with `--severity-critical` / `--severity-elevated`; explicit flags win and
both values must satisfy `1 > critical > elevated > 0`. A rate exactly equal
to a cutoff stays in the lower tier; empty input remains `unknown`. Each flag
overrides only its corresponding configured cutoff. The working-directory
`severity` object replaces the home-directory object; omitted cutoffs then
use the built-in defaults.

## Supported input

- Plain text with timestamps and levels, for example
  `2026-08-20 09:00:01 ERROR Payment failed`.
- JSON Lines with common aliases such as `timestamp`, `time`, `ts`, `level`,
  `severity`, `message`, and `msg`.
- CSV files with a header row and a `message`, `msg`, or `text` column.
  Use `timestamp` and `level` for the usual fields. Other columns become
  metadata strings. Quoted commas, doubled quotes, and multiline fields are
  supported. CSV also works with gzip and zstd in batch and streaming reads.
- Multiple files, shell globs, stdin, and mixed formats in one input.

Naive timestamps are treated as UTC for deterministic results. Set `tz` in
`.logscoperc` or use `logscope --timezone America/New_York read app.log` to
choose a display timezone. JSON timestamps and analysis windows remain in UTC.
The `read --tz` option overrides the global display setting for that command.
`--time-format` accepts the
tokens `YYYY`, `MM`, `DD`, `HH`, `mm`, `ss`, and `SSS`.

## Design and development

The parser → grouping → analysis → output/dashboard flow is documented in
[ARCHITECTURE.md](ARCHITECTURE.md). Contribution setup, validation, and pull
request expectations live in [CONTRIBUTING.md](CONTRIBUTING.md). The code is
kept in small, testable modules under `packages/cli/src`. Development
commands:

```bash
bun install
bun test
bun run typecheck
bun run dev -- stats sample.log
```

logscope is intentionally offline and heuristic. It does not send logs to an
AI service and the roadmap excludes AI root-cause hints, AI Git correlation,
and an AI-agent MCP server.

## License

MIT
