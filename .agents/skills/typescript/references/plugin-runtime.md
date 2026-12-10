# TypeScript plugin runtime

## Key files

- `src/harness/harness.ts` defines the shared harness contract. Each harness directory owns its native commands, manifest checks, skill inventory, and transcript parser. `src/harness/registry.ts` lists the supported harnesses and `src/harness/install.ts` runs the shared install workflow.
- `src/manifests/check.ts` parses and checks plugin manifests. `src/authoring/` contains skill scaffolding and linting.
- `scripts/build-release-tree.ts` builds the static tree consumed by installation probes and publication.
- `evals/scenarios/` contains evaluation case data. `evals/cli.ts` runs cases and writes reports.

## Patterns

- Follow existing named export conventions. Keep public command arguments and outputs deliberate and covered by tests.
- Parse external configuration with Effect Schema at the boundary. Derive types from schemas when the schema owns the shape.
- Use schema-backed tagged errors for domain failures. Preserve the original error as `cause` when narrowing it.
- Keep skill definitions in Markdown and frontmatter under `skills/`, with references in the owning skill directory. Keep executable code and development skills out of the built plugin.

## Verification

```sh
bun run typecheck
bun run lint:effect-rules
bun test
```
