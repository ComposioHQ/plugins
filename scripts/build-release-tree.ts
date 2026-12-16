import { Console, Effect, FileSystem, Path, Schema, Stdio } from "effect";
import { harnesses } from "../src/harness/registry";
import { copyStaticTree } from "./lib/static-tree";

class InvalidReleaseDestination extends Schema.TaggedError<InvalidReleaseDestination>()("InvalidReleaseDestination", {
  message: Schema.String,
}) {}

const releasePackage = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    version: Schema.String,
    description: Schema.optionalKey(Schema.String),
    license: Schema.optionalKey(Schema.String),
    keywords: Schema.optionalKey(Schema.Array(Schema.String)),
    repository: Schema.optionalKey(Schema.Json),
    pi: Schema.Struct({ skills: Schema.Array(Schema.String) }),
  }),
);

export const buildReleaseTree = (source: string, dest: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const target = path.resolve(dest);
    const root = yield* fs.realPath(source);

    if (yield* fs.exists(target)) {
      const info = yield* fs.lstat(target);

      if (info.type !== "Directory" || (yield* fs.readDirectory(target)).length > 0) {
        return yield* new InvalidReleaseDestination({
          message: "Release destination must be an empty directory: " + target,
        });
      }
    }

    const paths = new Set(["README.md", "LICENSE", "assets/logo.png"]);

    for (const host of harnesses) {
      paths.add(host.manifest);
      paths.add(host.skills);

      for (const marketplace of host.marketplaces) paths.add(marketplace);

      for (const rule of host.rules) paths.add(rule);

      if (host.mcp) paths.add(host.mcp.file);
    }

    yield* fs.makeDirectory(path.dirname(target), { recursive: true });
    const parent = yield* fs.realPath(path.dirname(target));
    const staging = yield* fs.makeTempDirectoryScoped({ directory: parent, prefix: ".plugin-release-" });

    for (const entry of paths) {
      const original = path.join(root, entry);
      const copy = path.join(staging, entry);

      yield* fs.makeDirectory(path.dirname(copy), { recursive: true });

      if (entry === "package.json") {
        const pkg = yield* Schema.decodeUnknownEffect(releasePackage)(yield* fs.readFileString(original));

        yield* fs.writeFileString(copy, JSON.stringify(pkg, null, 2) + "\n");
      } else {
        yield* copyStaticTree(original, copy);
      }
    }

    yield* fs.rename(staging, target);
  }).pipe(Effect.scoped);

const main = Effect.gen(function* () {
  const path = yield* Path.Path;
  const args = yield* (yield* Stdio.Stdio).args;

  if (args.length !== 1) {
    yield* Console.error("Usage: bun run build:release <empty-or-new-directory>");
    process.exitCode = 2;
    return;
  }

  yield* buildReleaseTree(path.resolve(import.meta.dir, ".."), args[0]);
});

if (import.meta.main) {
  const BunRuntime = await import("@effect/platform-bun/BunRuntime");
  const BunServices = await import("@effect/platform-bun/BunServices");

  BunRuntime.runMain(main.pipe(Effect.provide(BunServices.layer)));
}
