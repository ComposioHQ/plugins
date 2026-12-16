import { createHash } from "node:crypto";
import { Option, Schema } from "effect";

export const BUCKETS = 10_000;

export const VariantName = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,63}$/));

export const ExperimentId = Schema.String.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), Schema.isMaxLength(64));

export const Arm = Schema.Struct({
  variant: VariantName,
  weight: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
});

export const Experiment = Schema.Struct({
  id: ExperimentId,
  coverage: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: BUCKETS })),
  arms: Schema.NonEmptyArray(Arm).check(
    Schema.makeFilter(
      (arms) =>
        new Set(arms.map((arm) => arm.variant)).size === arms.length || "Each arm must use a different variant.",
    ),
  ),
});

export type Experiment = typeof Experiment.Type;

/**
 * Returns the arm variant for an install, or none when its bucket falls outside coverage and it gets the stable variant.
 * Each arm owns a fixed slice of the bucket space and coverage fills each slice from its start,
 * so raising coverage only adds installs and never moves an assigned one.
 */
export const assignArm = (experiment: Experiment, installId: string): Option.Option<string> => {
  const digest = createHash("sha256").update(`${experiment.id}:${installId}`).digest("hex");
  const bucket = Number.parseInt(digest.slice(0, 8), 16) % BUCKETS;
  const totalWeight = experiment.arms.reduce((sum, arm) => sum + arm.weight, 0);

  let weightBefore = 0;

  for (const arm of experiment.arms) {
    const start = Math.floor((BUCKETS * weightBefore) / totalWeight);
    const end = start + Math.floor((experiment.coverage * arm.weight) / totalWeight);

    if (bucket >= start && bucket < end) return Option.some(arm.variant);

    weightBefore += arm.weight;
  }

  return Option.none();
};
