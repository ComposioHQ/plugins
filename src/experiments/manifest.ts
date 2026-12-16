import { Schema } from "effect";
import type { Arm } from "./assign";
import { BUCKETS, ExperimentId, Experiment, VariantName } from "./assign";

export const MANIFEST_V1 = "manifest.json";
export const MANIFEST_V2 = "manifest.v2.json";

const Sha256 = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/));

/** The format CLI 0.6.7 and later decode. Only the stable variant has weight, so those clients never enter an experiment. */
export const ManifestV1 = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  generatedAt: Schema.String,
  commit: Schema.String,
  defaultVariant: VariantName,
  variants: Schema.Record(
    VariantName,
    Schema.Struct({
      version: Schema.String,
      weight: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
      url: Schema.String,
      sha256: Sha256,
    }),
  ),
});

export type ManifestV1 = typeof ManifestV1.Type;

const Bundle = Schema.Struct({ sha256: Sha256, url: Schema.String });

export const ManifestV2 = Schema.Struct({
  schemaVersion: Schema.Literal(2),
  commit: Schema.String,
  stable: Schema.Struct({ variant: VariantName, sha256: Sha256, url: Schema.String }),
  bundles: Schema.Record(VariantName, Bundle),
  experiment: Schema.NullOr(
    Schema.Struct({
      id: ExperimentId,
      coverage: Experiment.fields.coverage,
      buckets: Schema.Literal(BUCKETS),
      arms: Experiment.fields.arms,
    }),
  ),
}).check(
  Schema.makeFilter((manifest) => {
    const arms = (manifest.experiment?.arms ?? []).map((arm) => arm.variant).sort();

    return (
      JSON.stringify(Object.keys(manifest.bundles).sort()) === JSON.stringify(arms) ||
      "bundles must list exactly the experiment's arm variants."
    );
  }),
);

export type ManifestV2 = typeof ManifestV2.Type;

const describeArms = (arms: ReadonlyArray<typeof Arm.Type>) =>
  arms.map((arm) => `${arm.variant}:${arm.weight}`).join(", ");

/**
 * Lists why `next` cannot replace `published`. An experiment id names one fixed set of arms, weights, and bundles,
 * so changing any of them reassigns or silently alters running installs. Only coverage may change under the same id.
 */
export const frozenExperimentChanges = (published: ManifestV2, next: ManifestV2): ReadonlyArray<string> => {
  const before = published.experiment;
  const after = next.experiment;

  if (before === null || after === null || before.id !== after.id) return [];

  if (describeArms(before.arms) !== describeArms(after.arms)) {
    return [
      `Experiment "${after.id}" arms changed from [${describeArms(before.arms)}] to [${describeArms(after.arms)}].`,
    ];
  }

  return after.arms.flatMap(({ variant }) => {
    const was = published.bundles[variant].sha256;
    const now = next.bundles[variant].sha256;

    return was === now
      ? []
      : [`Experiment "${after.id}" arm "${variant}" bundle sha256 changed from ${was} to ${now}.`];
  });
};
