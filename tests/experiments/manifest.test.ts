import { describe, expect, test } from "bun:test";
import { Schema } from "effect";
import { frozenExperimentChanges, ManifestV2 } from "../../src/experiments/manifest";

const sha = (digit: string) => digit.repeat(64);
const bundle = (digit: string) => ({ sha256: sha(digit), url: `https://example.test/${digit}.zip` });
const experiment: NonNullable<ManifestV2["experiment"]> = {
  id: "2026-12-trigger-wording",
  coverage: 500,
  buckets: 10_000,
  arms: [
    { variant: "control", weight: 1 },
    { variant: "prefer-composio", weight: 1 },
  ],
};
const published: ManifestV2 = {
  schemaVersion: 2,
  commit: "abc1234",
  stable: { variant: "legacy-cli", ...bundle("0") },
  bundles: { control: bundle("1"), "prefer-composio": bundle("2") },
  experiment,
};

describe("frozenExperimentChanges", () => {
  test.each<{ name: string; next: ManifestV2 }>([
    { name: "a coverage ramp", next: { ...published, experiment: { ...experiment, coverage: 5_000 } } },
    { name: "a new stable bundle", next: { ...published, stable: { variant: "legacy-cli", ...bundle("9") } } },
    {
      name: "new content under a new experiment id",
      next: {
        ...published,
        bundles: { control: bundle("1"), "prefer-composio": bundle("8") },
        experiment: { ...experiment, id: "2027-01-trigger-wording" },
      },
    },
    { name: "an ended experiment", next: { ...published, bundles: {}, experiment: null } },
  ])("allows $name", ({ next }) => {
    expect(frozenExperimentChanges(published, next)).toEqual([]);
  });

  test("allows any experiment when none was running", () => {
    expect(frozenExperimentChanges({ ...published, bundles: {}, experiment: null }, published)).toEqual([]);
  });

  test.each<{ name: string; next: ManifestV2 }>([
    {
      name: "a changed arm weight",
      next: {
        ...published,
        experiment: {
          ...experiment,
          arms: [
            { variant: "control", weight: 1 },
            { variant: "prefer-composio", weight: 3 },
          ],
        },
      },
    },
    {
      name: "an added arm",
      next: {
        ...published,
        bundles: { ...published.bundles, "legacy-cli": bundle("0") },
        experiment: { ...experiment, arms: [...experiment.arms, { variant: "legacy-cli", weight: 1 }] },
      },
    },
    {
      name: "reordered arms",
      next: { ...published, experiment: { ...experiment, arms: [experiment.arms[1], experiment.arms[0]] } },
    },
    {
      name: "a changed arm bundle",
      next: { ...published, bundles: { control: bundle("1"), "prefer-composio": bundle("8") } },
    },
  ])("refuses $name under the same experiment id", ({ next }) => {
    expect(frozenExperimentChanges(published, next)).not.toEqual([]);
  });
});

describe("ManifestV2", () => {
  test.each([
    { name: "the published shape", manifest: published, valid: true },
    { name: "no experiment and no bundles", manifest: { ...published, bundles: {}, experiment: null }, valid: true },
    {
      name: "a bundle for a variant outside the experiment",
      manifest: { ...published, bundles: { ...published.bundles, "legacy-cli": bundle("0") } },
      valid: false,
    },
    { name: "an arm without a bundle", manifest: { ...published, bundles: { control: bundle("1") } }, valid: false },
    {
      name: "a bucket count other than 10,000",
      manifest: { ...published, experiment: { ...experiment, buckets: 100 } },
      valid: false,
    },
  ])("decoding $name succeeds: $valid", ({ manifest, valid }) => {
    expect(Schema.is(ManifestV2)(manifest)).toBe(valid);
  });
});
