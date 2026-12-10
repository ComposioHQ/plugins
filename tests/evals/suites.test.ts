import { expect, test } from "bun:test";
import { Effect } from "effect";
import { decodeSuite, loadSuites } from "../../evals/suites";

test("loads the legacy trigger and the two Phase 3 suites with the expected task mix", () => {
  const [legacy, smoke, benchmark] = Effect.runSync(loadSuites);

  expect(legacy.tasks).toHaveLength(1);
  expect(legacy.tasks[0].shouldTrigger).toBe(true);
  expect(smoke.tasks).toHaveLength(12);
  expect(smoke.tasks.filter(({ shouldTrigger }) => shouldTrigger)).toHaveLength(6);
  expect(benchmark.tasks).toHaveLength(98);
  expect(benchmark.tasks.filter(({ shouldTrigger }) => shouldTrigger)).toHaveLength(56);
  expect(benchmark.tasks.filter(({ shouldTrigger }) => !shouldTrigger)).toHaveLength(42);
  expect(new Set(benchmark.tasks.map(({ prompt }) => prompt)).size).toBe(98);

  for (const task of smoke.tasks) expect(benchmark.tasks).toContainEqual(task);
});

test("rejects empty suites, malformed or unlabelled tasks, and duplicate IDs", () => {
  const task = { id: "local-task", prompt: "Explain Git staging.", shouldTrigger: false };
  const id = "composio/test";

  for (const value of [
    { id, tasks: [] },
    { id, tasks: [{ id: task.id, prompt: task.prompt }] },
    { id, tasks: [{ ...task, shouldTrigger: "false" }] },
    { id, tasks: [{ ...task, prompt: " " }] },
    { id, tasks: [{ ...task, id: "../invalid" }] },
    { id, tasks: [task, { ...task, prompt: "What is a commit?" }] },
    { id: "../invalid", tasks: [task] },
  ]) {
    expect(Effect.runSync(Effect.isFailure(decodeSuite(value)))).toBe(true);
  }

  expect(Effect.runSync(decodeSuite({ id, tasks: [task] }))).toEqual({ id, tasks: [task] });
});
