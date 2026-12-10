# Effect runners

Use Effect's platform services in reusable programs. In Effect v4, `FileSystem` and `Path` come from `effect`, and `ChildProcess` comes from `effect/process`.

Bun is required for source-checkout development commands and CI runners. Provide `BunServices.layer` at those entry points and run the program with `BunRuntime.runMain`. In a module that also exports a program, load the Bun adapters inside the CLI entry block.

```ts
import { Console, Effect, Stdio } from "effect";

const main = Effect.gen(function* () {
  const stdio = yield* Stdio.Stdio;
  const args = yield* stdio.args;
  yield* Console.log(args.join(" "));
});

if (import.meta.main) {
  const BunRuntime = await import("@effect/platform-bun/BunRuntime");
  const BunServices = await import("@effect/platform-bun/BunServices");
  BunRuntime.runMain(main.pipe(Effect.provide(BunServices.layer)));
}
```

Read arguments through `Stdio` and environment options through `Config`. Reuse `src/process.ts` for commands whose output the runner needs to capture. Use `Effect.scoped` where the program owns temporary directories or processes.

Treat the plugin release as data. Keep development runners, runtime adapters, dependencies, and lifecycle scripts outside it. Use hosted MCP URLs for the harness manifests that declare MCP.
