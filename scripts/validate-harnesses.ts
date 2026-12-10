import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Effect, Path, Schema, Stdio } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { harnesses } from "../src/harness/registry";
import { checkManifests } from "../src/manifests/check";

class MissingReleaseTree extends Schema.TaggedError<MissingReleaseTree>()("MissingReleaseTree", {
  message: Schema.String,
}) {}

const main = Effect.gen(function* () {
  const stdio = yield* Stdio.Stdio;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const [tree] = yield* stdio.args;

  if (!tree) {
    return yield* new MissingReleaseTree({ message: "Pass the plugin-only release directory to validate." });
  }

  const source = path.resolve(tree);

  yield* checkManifests(source);

  for (const host of harnesses) {
    if (!host.validationArgs) continue;

    const command = ChildProcess.make(host.binary, host.validationArgs(source), {
      stdin: "ignore",
      stdout: "inherit",
      stderr: "inherit",
      forceKillAfter: "1 second",
    });
    const exitCode = yield* spawner.exitCode(command);

    if (exitCode !== 0) {
      process.exitCode = exitCode;
      return;
    }
  }
});

if (import.meta.main) {
  BunRuntime.runMain(main.pipe(Effect.provide(BunServices.layer)));
}
