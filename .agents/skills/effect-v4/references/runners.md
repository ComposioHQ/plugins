# Effect runners

Use Effect's platform services in reusable programs. In Effect v4, `FileSystem` and `Path` come from `effect`, `ChildProcess` comes from `effect/process`, and CLI parsing comes from `effect/cli`.

Bun is required for source-checkout development commands and CI runners. Provide `BunServices.layer` at those entry points and run the program with `BunRuntime.runMain`. In a module that also exports a program, load the Bun adapters inside the CLI entry block.

## CLI parsing (`effect/cli`)

Use `effect/cli` (`Command`, `Flag`, `Argument`, `CliError`) for script and runner CLIs instead of `node:util` `parseArgs` or manual `Stdio` argument parsing. `.oxlintrc.json` bans `util` and `node:util` across `src/`, `scripts/`, and `evals/`.

- **Hoist flag and argument definitions.** Define `Flag` and `Argument` objects in a top-level constant right after imports, then pass that constant into `Command.make(...)`. Do not define flags or arguments inline inside `Command.make`.
- **Naming and combinators.** Constructors use PascalCase (`Flag.String`, `Flag.Boolean`, `Flag.Int`, `Flag.Literals`, `Flag.Directory`, `Argument.String`), and combinators use camelCase (`Flag.withDescription`, `Flag.withDefault`, `Flag.withSchema`, `Flag.optional`, `Argument.variadic()`). Optional flags produce `Option` values.
- **Keep declarations self-describing.** Put descriptions, defaults, literal choices, and `Schema` checks on the `Flag`/`Argument` declaration so `--help` and parsing stay in sync. Keep domain defaults (such as a suite's `defaultRepeats`) in the decoded `Schema`, never in hardcoded ID branches.
- **Error rendering.** `Command.run(cmd, { version })` renders help and parse failures (`CliError`) automatically before failing. Catch errors at the `main` boundary, suppress duplicate printing when `CliError.isCliError(error)`, and set the exit code there.

```ts
import { Console, Effect, Option } from "effect";
import { Argument, CliError, Command, Flag } from "effect/cli";

const cliFlags = {
  target: Argument.String("target").pipe(Argument.withDescription("Target directory")),
  env: Flag.Literals("env", ["cli", "no-cli"]).pipe(Flag.withDescription("Execution mode"), Flag.optional),
};

const cliCommand = Command.make("example", cliFlags, ({ target, env }) =>
  Console.log(`${target} (${Option.getOrElse(env, () => "all")})`),
);

if (import.meta.main) {
  const BunRuntime = await import("@effect/platform-bun/BunRuntime");
  const BunServices = await import("@effect/platform-bun/BunServices");

  BunRuntime.runMain(
    Command.run(cliCommand, { version: "0.1.0" }).pipe(
      Effect.provide(BunServices.layer),
      Effect.catch((error) =>
        (CliError.isCliError(error) ? Effect.void : Console.error(String(error))).pipe(
          Effect.andThen(
            Effect.sync(() => {
              process.exitCode = 2;
            }),
          ),
        ),
      ),
    ),
  );
}
```

## Iteration, concurrency, and streaming

Pick the lightest construct that fits the data shape.

- **`Stream`** (`Stream.fromIterable`, `Stream.flatMap`, `Stream.range`, `Stream.splitLines`, `Stream.runHead` / `Stream.runForEach`): use for multi-dimensional Cartesian work plans (avoiding 3+ nested `for` loops and large intermediate arrays, as in `evals/cli.ts`), live subprocess or network I/O with backpressure, or early-stop streaming (as in `src/harness/codex/index.ts`). Extract the per-item Effect into one flat function taking a typed input object.
- **`Effect.forEach`** (with `{ discard: true }` or `{ concurrency }`): use for small, bounded lists of effectful steps where you want ordered result collection or structured concurrency (as in `scripts/verify-install.ts` and `scripts/validate-harnesses.ts`).
- **Plain `for...of` (synchronous)**: keep for pure, single-level, in-memory scans, especially with early `return` or local accumulator state (as in `src/harness/*/transcript.ts` and `evals/grade.ts`).

## Environment, subprocesses, and release boundary

Read environment options through `Config`. Reuse `src/process.ts` for commands whose output the runner needs to capture. Use `Effect.scoped` where the program owns temporary directories or processes.

Treat the plugin release as data. Keep development runners, runtime adapters, dependencies, and lifecycle scripts outside it. Use hosted MCP URLs for the harness manifests that declare MCP.
