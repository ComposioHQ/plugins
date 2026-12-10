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

    expect(benchmark.tasks).toEqual(expect.arrayContaining(smoke.tasks));
  }),
);

const task = { id: "local-task", prompt: "Explain Git staging.", shouldTrigger: false };
const validSuite = { id: "composio/test", defaultRepeats: 1, tasks: [task] } as const;

it.effect.each([
  { name: "missing defaultRepeats", value: { id: validSuite.id, tasks: [task] } },
  { name: "zero defaultRepeats", value: { ...validSuite, defaultRepeats: 0 } },
  { name: "fractional defaultRepeats", value: { ...validSuite, defaultRepeats: 1.5 } },
  { name: "empty task list", value: { ...validSuite, tasks: [] } },
  { name: "unlabelled task", value: { ...validSuite, tasks: [{ id: task.id, prompt: task.prompt }] } },
  { name: "non-boolean trigger label", value: { ...validSuite, tasks: [{ ...task, shouldTrigger: "false" }] } },
  { name: "blank prompt", value: { ...validSuite, tasks: [{ ...task, prompt: " " }] } },
  { name: "invalid task ID", value: { ...validSuite, tasks: [{ ...task, id: "../invalid" }] } },
  { name: "duplicate task ID", value: { ...validSuite, tasks: [task, { ...task, prompt: "What is a commit?" }] } },
  { name: "invalid suite ID", value: { ...validSuite, id: "../invalid" } },
])(
  "suite decoder rejects $name",
  Effect.fnUntraced(function* ({ value }) {
    expect(yield* Effect.isFailure(decodeSuite(value))).toBe(true);
  }),
);

it.effect(
  "suite decoder accepts a labelled task",
  Effect.fnUntraced(function* () {
    expect(yield* decodeSuite(validSuite)).toEqual(validSuite);
  }),
);
