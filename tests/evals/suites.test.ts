import { expect, it } from "@voila.dev/effect-bun-test";
import { Effect } from "effect";
import { decodeSuite, loadSuites } from "../../evals/suites";

it.effect(
  "loads the legacy trigger and the two Phase 3 suites with the expected task mix",
  Effect.fnUntraced(function* () {
    const [legacy, smoke, benchmark] = yield* loadSuites;

    expect(legacy.defaultRepeats).toBe(3);
    expect(legacy.tasks).toHaveLength(1);
    expect(legacy.tasks[0].shouldTrigger).toBe(true);
    expect(smoke.defaultRepeats).toBe(1);
    expect(smoke.tasks).toHaveLength(12);
    expect(smoke.tasks.filter(({ shouldTrigger }) => shouldTrigger)).toHaveLength(6);
    expect(benchmark.defaultRepeats).toBe(1);
    expect(benchmark.tasks).toHaveLength(98);
    expect(benchmark.tasks.filter(({ shouldTrigger }) => shouldTrigger)).toHaveLength(56);
    expect(benchmark.tasks.filter(({ shouldTrigger }) => !shouldTrigger)).toHaveLength(42);
    expect(new Set(benchmark.tasks.map(({ prompt }) => prompt)).size).toBe(98);

    for (const task of smoke.tasks) expect(benchmark.tasks).toContainEqual(task);
  }),
);

it.effect(
  "rejects empty suites, invalid defaultRepeats, malformed or unlabelled tasks, and duplicate IDs",
  Effect.fnUntraced(function* () {
    const task = { id: "local-task", prompt: "Explain Git staging.", shouldTrigger: false };
    const id = "composio/test";
    const defaultRepeats = 1;

    for (const value of [
      { id, tasks: [task] },
      { id, defaultRepeats: 0, tasks: [task] },
      { id, defaultRepeats: 1.5, tasks: [task] },
      { id, defaultRepeats, tasks: [] },
      { id, defaultRepeats, tasks: [{ id: task.id, prompt: task.prompt }] },
      { id, defaultRepeats, tasks: [{ ...task, shouldTrigger: "false" }] },
      { id, defaultRepeats, tasks: [{ ...task, prompt: " " }] },
      { id, defaultRepeats, tasks: [{ ...task, id: "../invalid" }] },
      { id, defaultRepeats, tasks: [task, { ...task, prompt: "What is a commit?" }] },
      { id: "../invalid", defaultRepeats, tasks: [task] },
    ]) {
      expect(yield* Effect.isFailure(decodeSuite(value))).toBe(true);
    }

    expect(yield* decodeSuite({ id, defaultRepeats, tasks: [task] })).toEqual({
      id,
      defaultRepeats,
      tasks: [task],
    });
  }),
);
