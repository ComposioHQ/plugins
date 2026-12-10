import { Schema } from "effect";
import triggers from "./scenarios/composio-triggers.json";
import benchmark from "./scenarios/phase-3-benchmark.json";
import smoke from "./scenarios/phase-3-smoke.json";

const text = Schema.Trimmed.check(Schema.isMinLength(1));
const uniqueIds = (entries: ReadonlyArray<{ id: string }>) =>
  new Set(entries.map((entry) => entry.id)).size === entries.length || "IDs must be unique";

const Task = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)),
  prompt: text,
  shouldTrigger: Schema.Boolean,
});

const Suite = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^composio\/[a-z0-9]+(?:-[a-z0-9]+)*$/)),
  defaultRepeats: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  tasks: Schema.NonEmptyArray(Task).check(Schema.makeFilter(uniqueIds)),
});

export type EvalTask = typeof Task.Type;
export const decodeSuite = Schema.decodeUnknownEffect(Suite);
export const loadSuites = Schema.decodeUnknownEffect(Schema.NonEmptyArray(Suite).check(Schema.makeFilter(uniqueIds)))([
  triggers,
  smoke,
  benchmark,
]);
