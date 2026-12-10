import { expect, test } from "bun:test";
import { hasAuthenticationError, hasCompletedTurn } from "../../evals/run";

test("classifies provider authentication errors from diagnostics", () => {
  const result = (data: object) => JSON.stringify({ type: "result", ...data });

  expect(
    hasAuthenticationError(
      "",
      result({
        duration_ms: 24017,
        is_error: true,
        result: "Tool execution failed",
      }),
    ),
  ).toBe(false);
  expect(
    hasAuthenticationError(
      "",
      result({
        is_error: false,
        result: "The user asked about authentication",
      }),
    ),
  ).toBe(false);
  expect(hasAuthenticationError("", result({ is_error: true, result: "Invalid API key" }))).toBe(true);
  expect(
    hasAuthenticationError(
      "",
      JSON.stringify({
        event: "result",
        result: { status: "error", error: "Please sign in to continue." },
      }),
    ),
  ).toBe(true);
});

test("a headless transcript must show a successful terminal turn", () => {
  const claudeResult = { type: "result", is_error: false };
  const piResult = { type: "agent_end", messages: [{ role: "assistant", stopReason: "stop" }] };
  const piSettled = { type: "agent_settled", aborted: false };

  const stream = (...events: unknown[]) => events.map((event) => JSON.stringify(event)).join("\n");

  for (const host of ["claude", "grok"] as const) {
    expect(hasCompletedTurn(host, stream(claudeResult))).toBe(true);
    expect(hasCompletedTurn(host, stream({ ...claudeResult, is_error: true }))).toBe(false);
    expect(hasCompletedTurn(host, stream({ type: "system", subtype: "init" }))).toBe(false);
  }

  expect(hasCompletedTurn("codex", stream({ type: "turn.completed" }))).toBe(true);
  expect(hasCompletedTurn("codex", stream({ type: "turn.failed" }))).toBe(false);
  expect(hasCompletedTurn("antigravity", stream({ event: "result", result: { status: "SUCCESS" } }))).toBe(true);
  expect(hasCompletedTurn("antigravity", stream({ event: "result", result: { status: "ERROR" } }))).toBe(false);
  expect(hasCompletedTurn("pi", stream(piResult, piSettled))).toBe(true);
  expect(hasCompletedTurn("pi", stream(piResult))).toBe(false);
  expect(
    hasCompletedTurn(
      "pi",
      stream(piResult, { ...piResult, messages: [{ role: "assistant", stopReason: "error" }] }, piSettled),
    ),
  ).toBe(false);
  expect(hasCompletedTurn("pi", stream(piResult, { ...piSettled, aborted: true }))).toBe(false);
});
