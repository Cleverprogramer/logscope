import type { AlertResult } from "./alert-rules.js";

/** Send triggered alert results to a JSON webhook endpoint. */
export async function sendAlertWebhook(endpoint: string, alerts: AlertResult[]): Promise<void> {
  let url: URL;
  try { url = new URL(endpoint); }
  catch { throw new Error("webhook URL must be an absolute HTTP(S) URL"); }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new Error("webhook URL must use HTTP or HTTPS");
  if (!alerts.length) return;
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "logscope" },
    body: JSON.stringify({ source: "logscope", timestamp: new Date().toISOString(), alerts }),
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`alert webhook returned HTTP ${response.status}`);
}
