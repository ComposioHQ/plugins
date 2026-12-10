# Effect v4 tests

Use `@voila.dev/effect-bun-test`, the Bun adapter for the `@effect/vitest` API. Pass an Effect-returning callback to `it.effect`, or use `it.live` when the test needs the real clock or console. For generator bodies, use `Effect.fnUntraced`. The test runner provides a scope and runs the Effect. Pure tests can use `bun:test` directly.

Provide the services the program needs. Use `BunServices.layer` for filesystem and child process tests. Keep mutable fixtures under `FileSystem.makeTempDirectoryScoped` so the test scope removes them after failure.

```ts
import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, it } from "@voila.dev/effect-bun-test";
import { Effect, FileSystem, Path } from "effect";

it.live(
  "round-trips a skill fixture",
  Effect.fnUntraced(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped();
    const file = path.join(root, "SKILL.md");
    yield* fs.writeFileString(file, "# Fixture\n");
    expect(yield* fs.readFileString(file)).toBe("# Fixture\n");
  }, Effect.provide(BunServices.layer)),
);
```

Assert on returned data, tagged failures, exit codes, or files produced by the actual entry point. Use `Effect.flip` to assert a typed failure. Provide an explicit test service with `Layer.succeed` when replacing a dependency. Keep direct assertions for pure functions and static data.
