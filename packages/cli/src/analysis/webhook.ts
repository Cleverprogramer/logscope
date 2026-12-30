import type { AlertResult } from "./alert-rules.js";

export interface WebhookRetryOptions {
  /** Total number of attempts, including the first request. */
  maxAttempts?: number;
  /** Per-attempt request timeout. */
  timeoutMs?: number;
  /** Initial exponential backoff delay. */
  baseDelayMs?: number;
  /** Maximum delay, including Retry-After. */
  maxDelayMs?: number;
}

function retryAfterMs(value: string | null, now: number): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1_000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** Send triggered alert results to a JSON webhook endpoint. */
export async function sendAlertWebhook(endpoint: string, alerts: AlertResult[], options: WebhookRetryOptions = {}): Promise<void> {
  let url: URL;
  try { url = new URL(endpoint); }
  catch { throw new Error("webhook URL must be an absolute HTTP(S) URL"); }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new Error("webhook URL must use HTTP or HTTPS");
  if (!alerts.length) return;
  const maxAttempts = options.maxAttempts ?? 3;
  const timeoutMs = options.timeoutMs ?? 5_000;
  const baseDelayMs = options.baseDelayMs ?? 100;
  const maxDelayMs = options.maxDelayMs ?? 2_000;
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) throw new Error("webhook max attempts must be a positive integer");
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error("webhook timeout must be positive");
  if (!Number.isFinite(baseDelayMs) || baseDelayMs < 0 || !Number.isFinite(maxDelayMs) || maxDelayMs < 0)
    throw new Error("webhook retry delays must be non-negative");

  const body = JSON.stringify({ source: "logscope", timestamp: new Date().toISOString(), alerts });
  let lastFailure: Error | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "logscope" },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.ok) return;
      const retryable = response.status === 429 || (response.status >= 500 && response.status <= 599);
      lastFailure = new Error(`alert webhook returned HTTP ${response.status}`);
      if (!retryable || attempt === maxAttempts) throw lastFailure;
      const hinted = retryAfterMs(response.headers.get("retry-after"), Date.now());
      await response.body?.cancel();
      const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      await delay(Math.min(maxDelayMs, hinted ?? backoff));
    } catch (error) {
      if (error === lastFailure) throw error;
      lastFailure = error instanceof Error ? error : new Error(String(error));
      if (attempt === maxAttempts) {
        throw new Error(`alert webhook failed after ${maxAttempts} attempts: ${lastFailure.message}`);
      }
      await delay(Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1)));
    }
  }
}
