# logscope

`logscope` is a terminal-first log analysis and observability toolkit. It
parses text, JSONL, Docker, and common infrastructure logs, then provides
filters, summaries, traces, metrics, reports, alerts, and a live dashboard.

## Runtime requirement

The CLI requires [Bun](https://bun.sh/) because it uses Bun's file, stream,
HTTP server, and process APIs. Node.js alone is not supported.

## Install

Install globally with Bun:

```bash
bun add --global logscope
```

Or install from npm with Bun already installed and available on `PATH`:

```bash
npm install --global logscope
```

Then run:

```bash
logscope --help
logscope stats app.log --json
```

## Examples

```bash
logscope read app.log --level error,warn --grep 'timeout|failed'
logscope trace app.log --min-events 2
logscope metrics app.log
logscope dashboard app.log
cat app.log | logscope read - --out jsonl
```

See the [full project README](https://github.com/Cleverprogramer/logscope#readme)
for the complete command guide, configuration, and examples.

## License

MIT. See [LICENSE](LICENSE).
