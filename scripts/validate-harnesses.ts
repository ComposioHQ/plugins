import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Console, Effect, Path } from "effect";
import { Argument, CliError, Command } from "effect/cli";
import { ChildProcess } from "effect/process";
import pkg from "../package.json";
import type { Harness } from "../src/harness/harness";
import { harnesses } from "../src/harness/registry";
import { checkManifests } from "../src/manifests/check";
import { capture } from "../src/process";

const validateArgs = {
  tree: Argument.String("tree").pipe(Argument.withDescription("Plugin-only release directory to validate")),
};

const validateHarness = (host: Harness, source: string) =>
  Effect.gen(function* () {
    if (!host.validationArgs) return undefined;

    const command = ChildProcess.make(host.binary, host.validationArgs(source), {
      stdin: "ignore",
      forceKillAfter: "1 second",
    });
    const output = yield* capture(command, 4 * 1024 * 1024);

    return { host, output };
  });

const validateCommand = Command.make("validate-harnesses", validateArgs, ({ tree }) =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const source = path.resolve(tree);

    yield* checkManifests(source);

    const results = yield* Effect.forEach(harnesses, (host) => validateHarness(host, source), {
      concurrency: "unbounded",
    });

    for (const entry of results) {
      if (!entry) continue;

      const stdout = entry.output.stdout.toString().trim();
      const stderr = entry.output.stderr.toString().trim();

      if (stdout) yield* Console.log(stdout);

      if (stderr) yield* Console.error(stderr);

      if (entry.output.exitCode !== 0 && process.exitCode === undefined) {
        process.exitCode = entry.output.exitCode;
      }
    }
  }),
);

if (import.meta.main) {
  BunRuntime.runMain(
    Command.run(validateCommand, { version: pkg.version }).pipe(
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
