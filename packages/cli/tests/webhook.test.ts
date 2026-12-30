import { expect, test } from "bun:test";
import { sendAlertWebhook } from "../src/analysis/webhook.js";

test("alert webhook sends triggered results as JSON", async () => {
  let received: unknown;
  const server = Bun.serve({ port: 0, fetch: async request => {
    expect(request.method).toBe("POST");
    expect(request.headers.get("content-type")).toBe("application/json");
    received = await request.json();
    return new Response("ok");
  } });
  try {
    await sendAlertWebhook(`http://127.0.0.1:${server.port}/alerts`, [
      { name: "errors", metric: "errors", value: 2, threshold: 1, triggered: true, samples: 2 },
    ]);
    expect(received).toMatchObject({ source: "logscope", alerts: [{ name: "errors", triggered: true }] });
  } finally { server.stop(true); }
});

test("alert webhook validates endpoint and response status", async () => {
  await expect(sendAlertWebhook("file:///tmp/alerts", [])).rejects.toThrow("HTTP or HTTPS");
  await expect(sendAlertWebhook("not a URL", [{ name: "x", metric: "errors", value: 1, threshold: 1, triggered: true, samples: 1 }]))
    .rejects.toThrow("absolute HTTP(S)");
  const server = Bun.serve({ port: 0, fetch: () => new Response("no", { status: 503 }) });
  try {
    await expect(sendAlertWebhook(`http://127.0.0.1:${server.port}/alerts`, [
      { name: "x", metric: "errors", value: 1, threshold: 1, triggered: true, samples: 1 },
    ])).rejects.toThrow("HTTP 503");
  } finally { server.stop(true); }
});

test("alert webhook retries rate limits and server errors before succeeding", async () => {
  let calls = 0;
  const server = Bun.serve({ port: 0, fetch: () => {
    calls++;
    return calls < 3 ? new Response("retry", { status: 503, headers: { "retry-after": "0" } }) : new Response("ok");
  } });
  try {
    await sendAlertWebhook(`http://127.0.0.1:${server.port}/alerts`, [
      { name: "x", metric: "errors", value: 1, threshold: 1, triggered: true, samples: 1 },
    ], { maxAttempts: 3, baseDelayMs: 0 });
    expect(calls).toBe(3);
  } finally { server.stop(true); }
});

test("alert webhook does not retry ordinary client errors", async () => {
  let calls = 0;
  const server = Bun.serve({ port: 0, fetch: () => { calls++; return new Response("bad request", { status: 400 }); } });
  try {
    await expect(sendAlertWebhook(`http://127.0.0.1:${server.port}/alerts`, [
      { name: "x", metric: "errors", value: 1, threshold: 1, triggered: true, samples: 1 },
    ], { maxAttempts: 4, baseDelayMs: 0 })).rejects.toThrow("HTTP 400");
    expect(calls).toBe(1);
  } finally { server.stop(true); }
});
