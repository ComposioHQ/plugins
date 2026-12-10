import { expect, test } from "bun:test";
import { antigravity } from "../../src/harness/antigravity";
import { claude } from "../../src/harness/claude";
import { codex } from "../../src/harness/codex";
import { grok } from "../../src/harness/grok";
import { pi } from "../../src/harness/pi";
import { hasAuthenticationError } from "../../evals/run";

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

const stream = (...events: unknown[]) => events.map((event) => JSON.stringify(event)).join("\n");

test.each([claude, grok])("$id requires a successful result to complete a turn", (host) => {
  const claudeResult = { type: "result", is_error: false };

  expect(host.hasCompletedTurn(stream(claudeResult))).toBe(true);
  expect(host.hasCompletedTurn(stream({ ...claudeResult, is_error: true }))).toBe(false);
  expect(host.hasCompletedTurn(stream({ type: "system", subtype: "init" }))).toBe(false);
});

test("a headless transcript must show a successful terminal turn", () => {
  const piResult = { type: "agent_end", messages: [{ role: "assistant", stopReason: "stop" }] };
  const piSettled = { type: "agent_settled", aborted: false };

  expect(codex.hasCompletedTurn(stream({ type: "turn.completed" }))).toBe(true);
  expect(codex.hasCompletedTurn(stream({ type: "turn.failed" }))).toBe(false);
  expect(antigravity.hasCompletedTurn(stream({ event: "result", result: { status: "SUCCESS" } }))).toBe(true);
  expect(antigravity.hasCompletedTurn(stream({ event: "result", result: { status: "ERROR" } }))).toBe(false);
  expect(pi.hasCompletedTurn(stream(piResult, piSettled))).toBe(true);
  expect(pi.hasCompletedTurn(stream(piResult))).toBe(false);
  expect(
    pi.hasCompletedTurn(
      stream(piResult, { ...piResult, messages: [{ role: "assistant", stopReason: "error" }] }, piSettled),
    ),
  ).toBe(false);
  expect(pi.hasCompletedTurn(stream(piResult, { ...piSettled, aborted: true }))).toBe(false);
});
