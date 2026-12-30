import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createIngestHandler } from "../src/commands/serve.js";
import { readLogFile } from "../src/reader.js";

describe("serve ingest", () => {
  test("/metrics exposes bounded ingest counters in Prometheus text format", async () => {
    const dir = await mkdtemp(join(tmpdir(), "logscope-serve-metrics-"));
    const handler = createIngestHandler(join(dir, "ingest.log"));
    try {
      await handler(new Request("http://localhost/healthz"));
      await handler(new Request("http://localhost/logs", { method: "POST", body: "one\ntwo\n" }));
      const response = await handler(new Request("http://localhost/metrics"));
      const body = await response.text();
      expect(response.headers.get("content-type")).toContain("text/plain; version=0.0.4");
      expect(body).toContain("logscope_http_requests_total 3");
      expect(body).toContain("logscope_ingest_accepted_posts_total 1");
      expect(body).toContain("logscope_ingest_bytes_total 8");
      expect(body).toContain("logscope_ingest_lines_total 2");
    } finally {
      await rm(dir, { recursive: true });
    }
  });

  test("ingest enforces byte caps and bearer auth before appending", async () => {
    const dir = await mkdtemp(join(tmpdir(), "logscope-serve-safe-"));
    const out = join(dir, "ingest.log");
    const handler = createIngestHandler(out, { maxBytes: 4, token: "local-secret" });
    const url = "http://localhost";
    try {
      expect((await handler(new Request(`${url}/healthz`))).status).toBe(200);
      expect((await handler(new Request(`${url}/logs`, { method: "POST", body: "x" }))).status).toBe(401);
      expect((await handler(new Request(`${url}/logs`, {
        method: "POST", headers: { authorization: "Bearer local-secret" }, body: "too large",
      }))).status).toBe(413);
      expect((await handler(new Request(`${url}/logs`, {
        method: "POST", headers: { authorization: "Bearer local-secret" }, body: "ok\n",
      }))).status).toBe(202);
      expect((await handler(new Request(`${url}/metrics`))).status).toBe(401);
      const metrics = await handler(new Request(`${url}/metrics`, { headers: { authorization: "Bearer local-secret" } }));
      expect(await metrics.text()).toContain("logscope_ingest_rejected_requests_total 3");
      const result = await readLogFile(out);
      expect(result.totalLines).toBe(1);
      expect(result.entries[0]?.message).toBe("ok");
    } finally {
      await rm(dir, { recursive: true });
    }
  });

  test("POSTed lines land in the output file and parse", async () => {
    const dir = await mkdtemp(join(tmpdir(), "logscope-serve-"));
    const out = join(dir, "ingest.log");
    const handler = createIngestHandler(out);
    const port = 17600 + Math.floor(Math.random() * 1000);

    const server = Bun.serve({ port, fetch: handler });

    try {
      await fetch(`http://localhost:${port}/healthz`).then((r) => expect(r.status).toBe(200));
      await fetch(`http://localhost:${port}/logs`, {
        method: "POST",
        body: "2026-08-20T09:00:00Z ERROR Payment failed for order 1\n",
      });
      await fetch(`http://localhost:${port}/logs`, {
        method: "POST",
        body: '{"timestamp":"2026-08-20T09:01:00Z","level":"info","msg":"shipped"}\n',
      });
      await new Promise((r) => setTimeout(r, 100));

      const result = await readLogFile(out);
      expect(result.totalLines).toBe(2);
      expect(result.entries[0]!.level).toBe("ERROR");
      expect(result.entries[1]!.level).toBe("INFO");

      // Unknown route → 404
      await fetch(`http://localhost:${port}/nope`).then((r) => expect(r.status).toBe(404));
    } finally {
      server.stop(true);
      await rm(dir, { recursive: true });
    }
  }, 10_000);
});
