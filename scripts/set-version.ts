import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Console, Effect, FileSystem, Path, Schema, Stdio } from "effect";
import { harnesses } from "../src/harness/registry";
import { checkManifests, stableVersion } from "../src/manifests/check";

class InvalidVersion extends Schema.TaggedError<InvalidVersion>()("InvalidVersion", {
  message: Schema.String,
}) {}

const version = Schema.String.check(Schema.isPattern(stableVersion));
const packageVersion = Schema.fromJsonString(Schema.Struct({ version }));
const decodeJsonObject = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.JsonObject));
const decodePlugins = Schema.decodeUnknownEffect(Schema.NonEmptyArray(Schema.JsonObject));

const setVersion = (next: string) =>
  Effect.gen(function* () {
    if (!stableVersion.test(next)) {
      return yield* new InvalidVersion({ message: "Use a version in x.y.z format." });
    }

    yield* checkManifests(".");
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const current = yield* Schema.decodeUnknownEffect(packageVersion)(yield* fs.readFileString("package.json"));

    if (Bun.semver.order(next, current.version) <= 0) {
      return yield* new InvalidVersion({ message: `Version must be higher than ${current.version}.` });
    }

    const manifests = new Set(harnesses.map((host) => host.manifest));
    const catalogs = new Set(harnesses.flatMap((host) => host.marketplaces));
    const updates: Array<{ file: string; contents: string }> = [];

    for (const file of manifests) {
      const data = yield* decodeJsonObject(yield* fs.readFileString(file));

      updates.push({ file, contents: JSON.stringify({ ...data, version: next }, null, 2) + "\n" });
    }

    for (const file of catalogs) {
      const data = yield* decodeJsonObject(yield* fs.readFileString(file));
      const [plugin, ...rest] = yield* decodePlugins(data.plugins);

      if (plugin.version !== undefined) {
        const plugins = [{ ...plugin, version: next }, ...rest];

        updates.push({ file, contents: JSON.stringify({ ...data, plugins }, null, 2) + "\n" });
      }
    }

    const staging = yield* fs.makeTempDirectoryScoped({ directory: ".", prefix: ".set-version-" });

    for (const [index, { contents }] of updates.entries()) {
      yield* fs.writeFileString(path.join(staging, String(index)), contents);
    }

    for (const [index, { file }] of updates.entries()) {
      yield* fs.rename(path.join(staging, String(index)), file);
    }
  }).pipe(Effect.scoped);

const main = Effect.gen(function* () {
  const args = yield* (yield* Stdio.Stdio).args;

  if (args.length !== 1) {
    return yield* new InvalidVersion({ message: "Usage: bun run set-version <x.y.z>" });
  }

  yield* setVersion(args[0]);
}).pipe(
  Effect.catchTag("InvalidVersion", (error) =>
    Effect.gen(function* () {
      yield* Console.error(error.message);
      process.exitCode = 1;
    }),
  ),
);

if (import.meta.main) {
  BunRuntime.runMain(main.pipe(Effect.provide(BunServices.layer)));
}
