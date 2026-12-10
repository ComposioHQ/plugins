# Effect v4 tests

Use `@voila.dev/effect-bun-test`, the Bun adapter for the `@effect/vitest` API. Pass an Effect-returning callback to `it.effect`, or use `it.live` when the test needs the real clock or console. For generator bodies, use `Effect.fnUntraced`. The test runner provides a scope and runs the Effect. Pure tests can use `bun:test` directly.

Share `BunServices.layer` across filesystem and child process tests in the same suite with `layer(...)`. Register the tests with the `it.effect` passed to the suite callback. Set `{ excludeTestServices: true }` on `layer(...)` when the suite needs the real clock or console. Use `Effect.provide` for services specific to one case.

Allocate mutable fixtures inside each test with `FileSystem.makeTempDirectoryScoped` so the test scope removes them after failure.

Use `it.effect.each(cases)` for independent Effect cases and `test.each(cases)` for pure cases. Use a title placeholder such as `$name` or `$id` to identify each row. Use sequential `Effect.forEach` when several checks share a scoped fixture.

```ts
import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, layer } from "@voila.dev/effect-bun-test";
import { Effect, FileSystem, Path } from "effect";

layer(BunServices.layer)((it) => {
  it.effect(
    "round-trips a skill fixture",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      const file = path.join(root, "SKILL.md");

      yield* fs.writeFileString(file, "# Fixture\n");
      expect(yield* fs.readFileString(file)).toBe("# Fixture\n");
    }),
  );
});
```

Assert on returned data, tagged failures, exit codes, or files produced by the actual entry point. Use `Effect.flip` to assert a typed failure. Provide an explicit test service with `Layer.succeed` when replacing a dependency. Keep direct assertions for pure functions and static data.
