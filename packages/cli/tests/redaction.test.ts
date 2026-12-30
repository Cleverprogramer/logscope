import { describe, expect, test } from "bun:test";
import { redactEntries, redactText } from "../src/redaction.js";

describe("redaction", () => {
  test("masks credential assignments, bearer tokens, and email addresses", () => {
    expect(redactText("login alice@example.com token=abc123 Authorization: Bearer abc.xyz"))
      .toBe("login [REDACTED_EMAIL] token=[REDACTED] Authorization: Bearer [REDACTED]");
  });
  test("recursively masks sensitive metadata keys without mutating input", () => {
    const entry = { line: 1, raw: "password=hunter2", timestamp: null, level: "INFO" as const,
      message: "password=hunter2", metadata: { auth: { api_key: "abc", user: "bob@example.com" } }, unparsed: false };
    const [safe] = redactEntries([entry]);
    expect(safe?.metadata).toEqual({ auth: { api_key: "[REDACTED]", user: "[REDACTED_EMAIL]" } });
    expect(safe?.raw).toBe("password=[REDACTED]");
    expect(entry.metadata.auth.api_key).toBe("abc");
  });
});
