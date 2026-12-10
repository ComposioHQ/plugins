# TypeScript test commands

Run `mise install` and `bun install --frozen-lockfile` in the source checkout.

```sh
bun run typecheck
bun run lint:effect-rules
bun run test:effect-rules
bun test
bun run check:manifests
bun run lint:skills
```

Run a focused file with `bun test tests/release.test.ts`. Run `bun run verify:install` for clean-home harness checks. It builds the release tree and checks the skill listing without a model call.

Unit and command tests live under `tests/`. The copied Oxlint rule fixtures use Node's test runner through `bun run test:effect-rules`. Run live model evals only when the task calls for them.
