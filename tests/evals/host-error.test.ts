import { expect, test } from "bun:test";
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
  expect(
    hasAuthenticationError(
      "",
      result({ is_error: true, result: "Invalid API key" }),
    ),
  ).toBe(true);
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
