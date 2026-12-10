import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Console, Effect, FileSystem, Path } from "effect";
import { createCell } from "../src/harness/cell";
import type { Harness } from "../src/harness/harness";
import { installAndList } from "../src/harness/install";
import { harnesses } from "../src/harness/registry";
import { buildReleaseTree } from "./build-release-tree";

const verifyHarness = (host: Harness, source: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      const cell = yield* createCell(host);
      const result = yield* installAndList(host, source, cell);

      return { host, result };
    }),
  );

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "composio-install-" });
  const source = path.join(root, "release");

  yield* buildReleaseTree(path.resolve(import.meta.dir, ".."), source);
  yield* Console.log("Harness       Status");

  const results = yield* Effect.forEach(harnesses, (host) => verifyHarness(host, source), {
    concurrency: "unbounded",
  });

  yield* Effect.forEach(
    results,
    ({ host, result }) =>
      Effect.gen(function* () {
        const suffix = result.status === "passed" ? "" : "  " + result.reason;

        yield* Console.log(host.id.padEnd(14) + result.status + suffix);

        if (result.status !== "passed") {
          if (result.detail) yield* Console.error(result.detail);

          process.exitCode = 1;
        }
      }),
    { discard: true },
  );

  yield* Console.log("opencode      deferred");
});

if (import.meta.main) {
  BunRuntime.runMain(main.pipe(Effect.scoped, Effect.provide(BunServices.layer)));
}
