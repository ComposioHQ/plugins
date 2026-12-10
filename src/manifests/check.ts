import { Console, Effect, Option, Schema, Stdio } from "effect";
import { harnesses } from "../harness/registry";
import { checkPackageManifest } from "./package";
import { openManifestTree } from "./tree";

export { stableVersion } from "./package";

class ManifestCheckError extends Schema.TaggedError<ManifestCheckError>()("ManifestCheckError", {
  diagnostics: Schema.Array(Schema.String),
}) {
  override get message() {
    return this.diagnostics.join("\n");
  }
}

export const checkManifests = (directory: string) =>
  Effect.gen(function* () {
    const tree = yield* openManifestTree(directory);
    const pkg = yield* checkPackageManifest(tree);

    yield* tree.checkSkills;

    // Each harness manifest must match the package version, so a package.json that fails to parse ends those checks.
    if (Option.isSome(pkg)) {
      for (const host of harnesses) yield* host.checkManifest(tree, pkg.value);
    }

    yield* tree.checkPluginFiles;

    if (tree.diagnostics.length) return yield* new ManifestCheckError({ diagnostics: tree.diagnostics });
  });

if (import.meta.main) {
  const BunRuntime = await import("@effect/platform-bun/BunRuntime");
  const BunServices = await import("@effect/platform-bun/BunServices");
  const main = Effect.gen(function* () {
    const stdio = yield* Stdio.Stdio;
    const [root = "."] = yield* stdio.args;

    yield* checkManifests(root);
  });

  BunRuntime.runMain(
    main.pipe(
      Effect.tapError((error) => Console.error(error.message)),
      Effect.provide(BunServices.layer),
    ),
    { disableErrorReporting: true },
  );
}
