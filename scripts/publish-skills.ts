import { Config, Console, Effect, FileSystem, Option, Path, Schema } from "effect";
import { frozenExperimentChanges, MANIFEST_V1, MANIFEST_V2, ManifestV1, ManifestV2 } from "../src/experiments/manifest";
import { buildSkillBundles } from "./build-skill-bundles";
import { checkedCommand, runCommand } from "./lib/command";

const MANIFEST_REF = "refs/heads/skills-manifest";

class FrozenExperimentChanged extends Schema.TaggedError<FrozenExperimentChanged>()("FrozenExperimentChanged", {
  message: Schema.String,
}) {}

class InvalidPublishedManifest extends Schema.TaggedError<InvalidPublishedManifest>()("InvalidPublishedManifest", {
  message: Schema.String,
  cause: Schema.Unknown,
}) {}

const publishReleaseAssets = (tag: string, sha: string, outDir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const manifests = [MANIFEST_V1, MANIFEST_V2];
    const assets = (yield* fs.readDirectory(outDir))
      .filter((file) => file.endsWith(".zip") || manifests.includes(file))
      .map((file) => path.join(outDir, file));
    const existing = yield* runCommand("gh", ["release", "view", tag]);

    if (existing.exitCode === 0) {
      // Reuse published ZIPs and their matching manifests on reruns so client checksums stay valid.
      const downloads = yield* Effect.forEach(manifests, (manifest) =>
        runCommand("gh", ["release", "download", tag, "-p", manifest, "-D", outDir, "--clobber"]),
      );

      if (downloads.every((download) => download.exitCode === 0)) {
        yield* Console.log(`Reusing published release ${tag} and its manifests.`);
        return;
      }

      yield* checkedCommand("gh", ["release", "upload", tag, ...assets]);
      return;
    }

    yield* checkedCommand("gh", [
      "release",
      "create",
      tag,
      ...assets,
      "--target",
      sha,
      "--title",
      `Skill bundles ${tag}`,
      "--notes",
      `Automated skill bundle release for ${sha}.`,
    ]);
  });

const previousManifest = Schema.fromJsonString(Schema.Struct({ commit: Schema.NonEmptyString }));

/** Reads the skills-manifest branch head and the manifests it serves. None means the branch does not exist yet. */
export const readPublishedManifests = (repoRoot: string) =>
  Effect.gen(function* () {
    const cwd = { cwd: repoRoot };
    const remoteLine = yield* checkedCommand("git", ["ls-remote", "--heads", "origin", MANIFEST_REF], cwd);
    const head = remoteLine.split(/\s+/)[0];

    if (!head) return Option.none();

    yield* checkedCommand("git", ["fetch", "--no-tags", "origin", head], cwd);
    const v1 = yield* runCommand("git", ["show", `${head}:${MANIFEST_V1}`], cwd);
    const v2 = yield* runCommand("git", ["show", `${head}:${MANIFEST_V2}`], cwd);
    const commit = Option.map(Schema.decodeUnknownOption(previousManifest)(v1.stdout), (manifest) => manifest.commit);

    if (v2.exitCode !== 0) return Option.some({ head, commit, manifest: Option.none<ManifestV2>() });

    const manifest = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(ManifestV2))(v2.stdout).pipe(
      Effect.mapError(
        (cause) => new InvalidPublishedManifest({ message: `Published ${MANIFEST_V2}: ${cause.message}`, cause }),
      ),
    );

    return Option.some({ head, commit, manifest: Option.some(manifest) });
  });

export const requireFrozenExperiment = (published: Option.Option<ManifestV2>, next: ManifestV2) => {
  const changes = Option.match(published, {
    onNone: () => [],
    onSome: (manifest) => frozenExperimentChanges(manifest, next),
  });

  if (changes.length === 0) return Effect.void;

  return Effect.fail(
    new FrozenExperimentChanged({
      message: [
        ...changes,
        "Only coverage may change while an experiment runs. Start a new experiment id to change its content.",
      ].join("\n"),
    }),
  );
};

const updateManifestBranch = (repoRoot: string, sha: string, outDir: string, previous: Option.Option<string>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const cwd = { cwd: repoRoot };
    const gitDir = yield* checkedCommand("git", ["rev-parse", "--absolute-git-dir"], cwd);
    const workDir = yield* fs.makeTempDirectoryScoped({ prefix: "composio-manifest-branch-" });

    for (const manifest of [MANIFEST_V1, MANIFEST_V2]) {
      yield* fs.copyFile(path.join(outDir, manifest), path.join(workDir, manifest));
    }

    const gitOptions = {
      cwd: workDir,
      env: { GIT_DIR: gitDir, GIT_WORK_TREE: workDir, GIT_INDEX_FILE: path.join(workDir, ".index") },
    };

    yield* checkedCommand("git", ["add", "--force", "--", MANIFEST_V1, MANIFEST_V2], gitOptions);
    const tree = yield* checkedCommand("git", ["write-tree"], gitOptions);
    const parents = Option.match(previous, { onNone: () => [], onSome: (head) => ["-p", head] });
    const commit = yield* checkedCommand(
      "git",
      [
        "-c",
        "user.name=github-actions",
        "-c",
        "user.email=41898282+github-actions[bot]@users.noreply.github.com",
        "commit-tree",
        tree,
        ...parents,
        "-m",
        `Update skill manifest for ${sha.slice(0, 7)}`,
      ],
      gitOptions,
    );
    const lease = Option.match(previous, {
      onNone: () => [],
      onSome: (head) => [`--force-with-lease=${MANIFEST_REF}:${head}`],
    });

    yield* checkedCommand("git", ["push", ...lease, "origin", `${commit}:${MANIFEST_REF}`], cwd);
  }).pipe(Effect.scoped);

export const publishSkills = (options: {
  readonly repoRoot: string;
  readonly repository: string;
  readonly sha: string;
}) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const { repoRoot, repository, sha } = options;
    const tag = `skills-${sha.slice(0, 7)}`;
    const published = yield* readPublishedManifests(repoRoot);
    const publishedCommit = Option.flatMap(published, (branch) => branch.commit);

    if (Option.isSome(publishedCommit) && publishedCommit.value !== sha) {
      const ancestor = yield* runCommand("git", ["merge-base", "--is-ancestor", sha, publishedCommit.value], {
        cwd: repoRoot,
      });

      if (ancestor.exitCode === 0) {
        yield* Console.log(`Skipping publish: ${publishedCommit.value} is already newer than ${sha}.`);
        return;
      }
    }

    const outDir = yield* fs.makeTempDirectoryScoped({ prefix: "composio-skill-publish-" });
    const { v2 } = yield* buildSkillBundles({
      root: repoRoot,
      outDir,
      commit: sha,
      baseDownloadUrl: `https://github.com/${repository}/releases/download/${tag}`,
    });

    yield* requireFrozenExperiment(
      Option.flatMap(published, (branch) => branch.manifest),
      v2,
    );
    yield* Console.log(
      `Built skill bundles for ${tag}. Stable ${v2.stable.variant}, experiment ${v2.experiment?.id ?? "none"}.`,
    );
    yield* publishReleaseAssets(tag, sha, outDir);
    yield* Schema.decodeUnknownEffect(Schema.fromJsonString(ManifestV1))(
      yield* fs.readFileString(path.join(outDir, MANIFEST_V1)),
    );
    yield* Schema.decodeUnknownEffect(Schema.fromJsonString(ManifestV2))(
      yield* fs.readFileString(path.join(outDir, MANIFEST_V2)),
    );
    yield* updateManifestBranch(
      repoRoot,
      sha,
      outDir,
      Option.map(published, (branch) => branch.head),
    );
  }).pipe(Effect.scoped);

const main = Effect.gen(function* () {
  const path = yield* Path.Path;
  const sha = (yield* Config.String("GITHUB_SHA").pipe(Config.withDefault(""))).trim();
  const repository = (yield* Config.String("GITHUB_REPOSITORY").pipe(Config.withDefault(""))).trim();

  if (!sha || !repository) {
    yield* Console.error("GITHUB_SHA and GITHUB_REPOSITORY must be set.");
    process.exitCode = 2;
    return;
  }

  yield* publishSkills({ repoRoot: path.resolve(import.meta.dir, ".."), repository, sha });
});

if (import.meta.main) {
  const BunRuntime = await import("@effect/platform-bun/BunRuntime");
  const BunServices = await import("@effect/platform-bun/BunServices");

  BunRuntime.runMain(main.pipe(Effect.provide(BunServices.layer)));
}
