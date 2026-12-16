# Add or edit a skill

From the repository root, run `bun run new:skill my-skill`. To edit an existing skill, open its `skills/<name>/SKILL.md` directly.

1. Keep the generated `name` and replace the `description` with what the skill does and when someone would use it.
2. In the body, write the steps the agent should follow. Keep the entry at or below 8,000 bytes. Put longer examples in a file such as `references/example.md` inside the skill folder and link to it with a relative Markdown link.
3. Run `bun run lint:skills`. Each message names the file and explains the fix.

The same Markdown files ship to every supported harness.

## Run a skill experiment

The Composio CLI installs one Composio skill per user, so at most one experiment runs at a time. `experiments/skills.json` decides which bundle each install gets.

```json
{
  "stable": "legacy-cli",
  "variants": {
    "control": {},
    "legacy-cli": { "skill": "experiments/legacy-cli" },
    "prefer-composio": { "overlay": "experiments/prefer-composio" }
  },
  "experiment": null
}
```

- `stable` names the variant that every install outside the experiment gets.
- `variants` names each bundle. An empty entry ships `skills/composio`. An `overlay` entry copies its files on top of `skills/composio`. A `skill` entry replaces it with a complete tree.
- `experiment` is the running experiment, or `null` when none runs.

Each merge to `main` that changes `skills/`, `experiments/`, or the bundle scripts publishes the release `skills-<sha7>` with one ZIP per variant. It then updates the `skills-manifest` branch. `manifest.v2.json` lists the stable bundle, one bundle per experiment arm, and the experiment. `manifest.json` keeps the version 1 format for CLI 0.6.7 and later. It gives the stable variant weight 100 and every other variant weight 0. Those clients never enter an experiment, and `COMPOSIO_SKILL_VARIANT` still selects any variant for local testing. A bundle's sha256 depends only on its files, so it identifies the content.

Run `bun run build:skills-manifest --out <dir> --commit <sha> --base-url <url>` to build both manifests and the ZIPs locally without publishing.

### Start an experiment

1. Add the variant directory and its entry in `variants`.
2. Set `experiment`. Use a new kebab-case `id` and never reuse one.

   ```json
   "experiment": {
     "id": "2026-12-trigger-wording",
     "coverage": 500,
     "arms": [
       { "variant": "control", "weight": 1 },
       { "variant": "prefer-composio", "weight": 1 }
     ]
   }
   ```

   `coverage` is the share of installs in the experiment, in basis points from 0 to 10000. A value of 500 enrolls 5%. Each arm's `weight` sets its share of the enrolled installs.
3. Run `bun run check:skill-experiment` and open a pull request.

### Ramp an experiment

Raise `coverage` and merge. A higher coverage only adds installs, and every enrolled install keeps its arm. Lowering coverage returns some enrolled installs to the stable variant.

### End an experiment

Set `experiment` to `null`. To ship the winning variant, make it `stable` or move its files into `skills/composio`. Every install gets the stable bundle at its next manifest refresh.

### Freeze rule

An experiment id names a fixed list of arms, in order, with fixed weights and fixed bundle sha256 values. Only `coverage` may change while the id runs. Publishing fails when the published `manifest.v2.json` has the same id and any of these differ. Pull request CI runs the same check against the published branch.

Any change to a file that an arm bundles breaks the rule. That includes `skills/composio` while `control` or an overlay variant is an arm. End the experiment or start a new id to change that content.

### Assignment

`assignArm` in [`src/experiments/assign.ts`](../src/experiments/assign.ts) is the reference implementation for clients. An install's bucket is the first 8 hex digits of `sha256("<experiment id>:<install id>")` read as an integer, modulo 10000. Arm `i` starts at bucket `floor(10000 × weight of arms before i ÷ total weight)` and spans `floor(coverage × weight of arm i ÷ total weight)` buckets. Any other bucket gets the stable variant. [`experiments/assignment-vectors.json`](../experiments/assignment-vectors.json) lists golden cases for ports. An `expected` of `null` means the install gets the stable variant.

### Telemetry contract

The CLI adds three properties to every event.

| Property | Value |
| --- | --- |
| `skill_experiment` | The experiment id when the install is in an arm, otherwise `null` |
| `skill_variant` | The installed variant name |
| `skill_sha256` | The installed bundle's sha256 |

The CLI also sends one `skill_variant_assigned` exposure event, with the same properties, the first time an install lands in an arm of an experiment id. Compare arms over exposed installs only. Installs outside coverage and version 1 clients are not in the experiment.
