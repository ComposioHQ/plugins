import { expect, test } from "bun:test";
import { harnesses } from "../../src/harness/registry";
import { runCell } from "../../evals/run";
test("an unavailable credential blocks the cell before harness installation", async () => {
  const outcome = await runCell(
    { ...harnesses[0], credential: "UNWIRED_EVAL_TEST_KEY" },
    "missing",
    "cli",
    "unused",
  );
  expect(outcome).toEqual({
    status: "blocked",
    reason: "missing-credential UNWIRED_EVAL_TEST_KEY",
  });
});
test("the eval CLI lists without a run, requires a selector, and rejects unknown flags", () => {
  const run = (...args: string[]) =>
    Bun.spawnSync([process.execPath, "evals/cli.ts", ...args]);
  expect(run("--list").stdout.toString().trim()).toBe("composio/triggers\ncomposio/paid-web-search");
  expect(run().exitCode).toBe(2);
  expect(run("--unknown").exitCode).toBe(2);
});
