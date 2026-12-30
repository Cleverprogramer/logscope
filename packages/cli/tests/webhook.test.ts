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
