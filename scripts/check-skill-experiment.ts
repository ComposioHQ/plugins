import { Console, Effect, FileSystem, Option, Path } from "effect";
import { buildSkillBundles } from "./build-skill-bundles";
import { checkedCommand } from "./lib/command";
import { readPublishedManifests, requireFrozenExperiment } from "./publish-skills";

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.resolve(import.meta.dir, "..");
  const outDir = yield* fs.makeTempDirectoryScoped({ prefix: "composio-skill-check-" });
  const { v2 } = yield* buildSkillBundles({
    root,
    outDir,
    commit: yield* checkedCommand("git", ["rev-parse", "HEAD"], { cwd: root }),
    baseDownloadUrl: "https://example.invalid/skill-check",
  });
  const published = Option.flatMap(yield* readPublishedManifests(root), (branch) => branch.manifest);

  yield* requireFrozenExperiment(published, v2);
  yield* Console.log(
    Option.match(published, {
      onNone: () => "No published manifest.v2.json yet. Nothing to compare.",
      onSome: (manifest) =>
        `Experiment "${v2.experiment?.id ?? "none"}" is compatible with published "${manifest.experiment?.id ?? "none"}".`,
    }),
  );
}).pipe(Effect.scoped);

if (import.meta.main) {
  const BunRuntime = await import("@effect/platform-bun/BunRuntime");
  const BunServices = await import("@effect/platform-bun/BunServices");

  BunRuntime.runMain(main.pipe(Effect.provide(BunServices.layer)));
}
