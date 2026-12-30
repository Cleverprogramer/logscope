import type { Command } from "commander";
import chalk from "chalk";
import { appendFileSync } from "node:fs";

export interface ServeOptions {
  /** TCP port to listen on. */
  port?: string;
  /** File where received lines are appended. */
  out?: string;
  /** Maximum body size in bytes. */
  maxBytes?: string;
  /** Optional bearer token required for ingest and metrics. */
  token?: string;
}

export interface IngestHandlerOptions {
  maxBytes?: number;
  token?: string;
}

export interface IngestMetrics {
  requests: number;
  acceptedPosts: number;
  bytes: number;
  lines: number;
  rejectedRequests: number;
}

export function renderIngestMetrics(metrics: IngestMetrics): string {
  return [
    "# HELP logscope_http_requests_total Total requests handled by the ingest server.",
    "# TYPE logscope_http_requests_total counter",
    `logscope_http_requests_total ${metrics.requests}`,
    "# HELP logscope_ingest_accepted_posts_total Accepted POST requests to /logs.",
    "# TYPE logscope_ingest_accepted_posts_total counter",
    `logscope_ingest_accepted_posts_total ${metrics.acceptedPosts}`,
    "# HELP logscope_ingest_bytes_total UTF-8 bytes accepted at /logs.",
    "# TYPE logscope_ingest_bytes_total counter",
    `logscope_ingest_bytes_total ${metrics.bytes}`,
    "# HELP logscope_ingest_lines_total Physical log lines accepted at /logs.",
    "# TYPE logscope_ingest_lines_total counter",
    `logscope_ingest_lines_total ${metrics.lines}`,
    "# HELP logscope_ingest_rejected_requests_total Requests rejected by authentication or payload limits.",
    "# TYPE logscope_ingest_rejected_requests_total counter",
    `logscope_ingest_rejected_requests_total ${metrics.rejectedRequests}`,
    "",
  ].join("\n");
}

class PayloadTooLargeError extends Error {}

async function readBoundedText(request: Request, maxBytes: number): Promise<string> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new PayloadTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(body);
}

/** Build the request handler for an ingest server writing to `out`. */
export function createIngestHandler(out: string, options: IngestHandlerOptions = {}): (request: Request) => Promise<Response> {
  const maxBytes = options.maxBytes ?? 1_048_576;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new Error("max request bytes must be a positive integer");
  const metrics: IngestMetrics = { requests: 0, acceptedPosts: 0, bytes: 0, lines: 0, rejectedRequests: 0 };
  return async (request: Request) => {
    metrics.requests++;
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/healthz") {
      return new Response("ok\n");
    }
    if (options.token && ((request.method === "POST" && url.pathname === "/logs") ||
        (request.method === "GET" && url.pathname === "/metrics")) &&
        request.headers.get("authorization") !== `Bearer ${options.token}`) {
      metrics.rejectedRequests++;
      return new Response("unauthorized\n", { status: 401, headers: { "www-authenticate": "Bearer" } });
    }
    if (request.method === "GET" && url.pathname === "/metrics") {
      return new Response(renderIngestMetrics(metrics), {
        headers: { "content-type": "text/plain; version=0.0.4; charset=utf-8" },
      });
    }
    if (request.method === "POST" && url.pathname === "/logs") {
      const contentLength = request.headers.get("content-length");
      if (contentLength !== null) {
        const declaredBytes = Number(contentLength);
        if (!Number.isSafeInteger(declaredBytes) || declaredBytes < 0) {
          metrics.rejectedRequests++;
          return new Response("invalid content-length\n", { status: 400 });
        }
        if (declaredBytes > maxBytes) {
          metrics.rejectedRequests++;
          return new Response("payload too large\n", { status: 413 });
        }
      }
      let body: string;
      try {
        body = await readBoundedText(request, maxBytes);
      } catch (error) {
        if (!(error instanceof PayloadTooLargeError)) throw error;
        metrics.rejectedRequests++;
        return new Response("payload too large\n", { status: 413 });
      }
      if (body.length > 0) {
        appendFileSync(out, body.endsWith("\n") ? body : body + "\n", "utf8");
      }
      metrics.acceptedPosts++;
      metrics.bytes += new TextEncoder().encode(body).byteLength;
      if (body.length > 0) metrics.lines += body.replace(/\r\n/g, "\n").split("\n").length - (body.endsWith("\n") ? 1 : 0);
      return new Response("accepted\n", { status: 202 });
    }
    return new Response("not found\n", { status: 404 });
  };
}

/**
 * `logscope serve` — minimal HTTP ingest: every line POSTed to /logs is
 * appended verbatim to the output file, ready for tail/dashboard.
 */
export async function serveCommand(options: ServeOptions): Promise<void> {
  const port = Math.min(65535, Math.max(1, Number.parseInt(options.port ?? "7600", 10) || 7600));
  const out = options.out ?? "ingest.log";
  const maxBytes = Number(options.maxBytes ?? "1048576");
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new Error("--max-bytes must be a positive integer");

  const server = Bun.serve({ port, fetch: createIngestHandler(out, { maxBytes, token: options.token }) });

  console.log(
    chalk.dim(`── logscope ingest listening on :${port} → ${out}` +
      ` · POST /logs · GET /healthz and /metrics · max ${maxBytes} bytes${options.token ? " · bearer auth" : ""} · ctrl+c to stop ──`),
  );

  process.on("SIGINT", () => {
    server.stop(true);
    console.log(chalk.dim(`\n── serve stopped, ${out} kept ──`));
    process.exit(0);
  });
}

/** Register the serve subcommand on the CLI program. */
export function registerServeCommand(program: Command): void {
  program
    .command("serve")
    .description("Run an HTTP endpoint that appends posted logs to a file")
    .option("--port <n>", "TCP port to listen on", "7600")
    .option("--out <file>", "file to append received logs to", "ingest.log")
    .option("--max-bytes <n>", "maximum request body size in bytes", "1048576")
    .option("--token <token>", "require a bearer token for /logs and /metrics")
    .action(async (options: ServeOptions) => {
      try {
        await serveCommand(options);
      } catch (error) {
        console.error(chalk.red(`error:`), error instanceof Error ? error.message : error);
        process.exitCode = 1;
      }
    });
}
