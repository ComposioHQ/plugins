# Effect runners

Provide `BunServices.layer` at the CLI boundary and run the program with `BunRuntime.runMain`. Import Bun modules by subpath.

```ts
import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Console, Effect, Stdio } from "effect";

const main = Effect.gen(function* () {
  const stdio = yield* Stdio.Stdio;
  const args = yield* stdio.args;
  yield* Console.log(args.join(" "));
});

if (import.meta.main) {
  BunRuntime.runMain(main.pipe(Effect.provide(BunServices.layer)));
}
```

Read arguments through `Stdio` and environment options through `Config`. Use `FileSystem` and `Path` for file I/O and `ChildProcess` from `effect/process` for subprocesses. Reuse `src/process.ts` for commands whose output the runner needs to capture. Use `Effect.scoped` where the program owns temporary directories or processes.
