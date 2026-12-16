import { describe, expect, test } from "bun:test";
import { Option, Schema } from "effect";
import vectorsFile from "../../experiments/assignment-vectors.json";
import { assignArm, BUCKETS, Experiment } from "../../src/experiments/assign";

const vectors = Schema.decodeUnknownSync(
  Schema.Array(
    Schema.Struct({
      experimentId: Schema.String,
      coverage: Schema.Int,
      arms: Experiment.fields.arms,
      installId: Schema.String,
      expected: Schema.NullOr(Schema.String),
    }),
  ),
)(vectorsFile);
const decodeExperiment = Schema.decodeUnknownSync(Experiment);
const arms = [
  { variant: "control", weight: 2 },
  { variant: "legacy-cli", weight: 1 },
  { variant: "prefer-composio", weight: 1 },
];

describe("assignArm", () => {
  test.each(vectors)("$experimentId at coverage $coverage assigns $installId its expected arm", (vector) => {
    const experiment = decodeExperiment({ id: vector.experimentId, coverage: vector.coverage, arms: vector.arms });

    expect(Option.getOrNull(assignArm(experiment, vector.installId))).toBe(vector.expected);
  });

  test.each([
    { coverage: BUCKETS, shares: { control: 0.5, "legacy-cli": 0.25, "prefer-composio": 0.25, stable: 0 } },
    { coverage: 6_000, shares: { control: 0.3, "legacy-cli": 0.15, "prefer-composio": 0.15, stable: 0.4 } },
  ])("splits 100,000 random installs within 1% of each share at coverage $coverage", ({ coverage, shares }) => {
    const experiment = decodeExperiment({ id: "2026-12-split-check", coverage, arms });
    const counts = new Map<string, number>();
    const installs = 100_000;

    for (let i = 0; i < installs; i++) {
      const variant = Option.getOrElse(assignArm(experiment, crypto.randomUUID()), () => "stable");

      counts.set(variant, (counts.get(variant) ?? 0) + 1);
    }

    for (const [variant, share] of Object.entries(shares)) {
      expect(Math.abs((counts.get(variant) ?? 0) / installs - share)).toBeLessThanOrEqual(0.01);
    }
  });

  test("raising coverage keeps every assigned install in its arm", () => {
    const at = (coverage: number) => decodeExperiment({ id: "2026-12-ramp-check", coverage, arms });

    const ramp = [at(0), at(100), at(1_000), at(5_000), at(BUCKETS)];

    for (let i = 0; i < 10_000; i++) {
      const installId = crypto.randomUUID();
      const assigned = ramp.map((experiment) => assignArm(experiment, installId));

      expect(Option.isNone(assigned[0])).toBe(true);
      expect(Option.isSome(assigned[ramp.length - 1])).toBe(true);

      for (let step = 1; step < assigned.length; step++) {
        if (Option.isSome(assigned[step - 1])) expect(assigned[step]).toEqual(assigned[step - 1]);
      }
    }
  });

  test.each([
    { name: "coverage above the bucket count", experiment: { id: "2026-12-ok", coverage: BUCKETS + 1, arms } },
    { name: "a repeated arm variant", experiment: { id: "2026-12-ok", coverage: 100, arms: [arms[0], arms[0]] } },
    { name: "a zero-weight arm", experiment: { id: "2026-12-ok", coverage: 100, arms: [{ ...arms[0], weight: 0 }] } },
    { name: "no arms", experiment: { id: "2026-12-ok", coverage: 100, arms: [] } },
    { name: "a non-kebab id", experiment: { id: "2026_12 Trigger", coverage: 100, arms } },
  ])("refuses an experiment with $name", ({ experiment }) => {
    expect(() => decodeExperiment(experiment)).toThrow();
  });
});
