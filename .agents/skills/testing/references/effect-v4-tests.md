# Effect v4 tests

Keep Bun's test runner. Call `Effect.runPromise` in the callback and provide the services the program needs. Use `BunServices.layer` for filesystem and child process tests. Keep mutable fixtures under `FileSystem.makeTempDirectoryScoped` so the scope removes them after failure.

```ts
import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, test } from "bun:test";
import { Effect, FileSystem, Path } from "effect";

test("round-trips a skill fixture", () =>
  Effect.runPromise(Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped();
    const file = path.join(root, "SKILL.md");
    yield* fs.writeFileString(file, "# Fixture\n");
    expect(yield* fs.readFileString(file)).toBe("# Fixture\n");
  }).pipe(Effect.scoped, Effect.provide(BunServices.layer)))
);
```

Assert on returned data, tagged failures, exit codes, or files produced by the actual entry point. Use `Effect.flip` to assert a typed failure. Provide an explicit test service with `Layer.succeed` when replacing a dependency. Keep direct assertions for pure functions and static data.
