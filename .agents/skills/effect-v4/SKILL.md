---
name: effect-v4
description: Implement Effect v4 programs for plugin discovery, validation, installation, publishing, and evaluation. Use for schema-backed errors, platform services, scoped resources, runner entry points, and Effect lint rules.
---

# Effect v4

Use the installed `effect` and `@effect/platform-bun` types as the API reference. Their exact versions are pinned together in `package.json` and `bun.lock`.

- Use `Effect.gen(function* () { ... })` for workflows. Use `Effect.fn` when the function benefits from an annotated stack frame or span.
- Define services with `Context.Service` and build their layers explicitly.
- Model domain failures with `Schema.TaggedError`. Effect 4.2 uses this name for the constructor named `Schema.TaggedErrorClass` in pre-release builds. Recover with `Effect.catchTag` or `Effect.catchTags` and preserve `cause` when narrowing a failure.
- Wrap fallible operations with `Effect.try` or `Effect.tryPromise`. Use typed recovery inside workflows and report failures at the script's `main` boundary.
- Build CLI entry points with `effect/cli` (`Command`, `Flag`, `Argument`), never `node:util` `parseArgs`. Hoist `Flag` and `Argument` definitions into top-level constants right after imports.
- Keep harness definitions and skill content static. Store eval cases in JSON, TOML, or Markdown and parse them in the runner.

Read [Core patterns](references/core-patterns.md) for services and errors and [Runners](references/runners.md) for platform I/O, `effect/cli`, and streaming vs `Effect.forEach` patterns. Use [Upgrade workflow](references/upgrade-workflow.md) when changing Effect versions.

Verify with `bun run typecheck`, `bun run lint:effect-rules`, `bun run test:effect-rules`, and `bun test`.
