import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Config, Console, Effect, FileSystem, Option, Path, Schema } from "effect";
import { buildSkillBundles, skillManifest } from "./build-skill-bundles";
import { checkedCommand, runCommand } from "./lib/command";

const MANIFEST_BRANCH = "skills-manifest";

const publishReleaseAssets = (tag: string, sha: string, outDir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const assets = (yield* fs.readDirectory(outDir))
      .filter((file) => file.endsWith(".zip") || file === "manifest.json")
      .map((file) => path.join(outDir, file));
    const existing = yield* runCommand("gh", ["release", "view", tag]);

    if (existing.exitCode === 0) {
      // Reuse published ZIPs and their matching manifest on reruns so client checksums stay valid.
      const downloaded = yield* runCommand("gh", [
        "release",
        "download",
        tag,
        "-p",
        "manifest.json",
        "-D",
        outDir,
        "--clobber",
      ]);

      if (downloaded.exitCode === 0) {
        yield* Console.log(`Reusing published release ${tag} and its manifest.json.`);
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

const updateManifestBranch = (repoRoot: string, sha: string, manifestPath: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const cwd = { cwd: repoRoot };
    const gitDir = yield* checkedCommand("git", ["rev-parse", "--absolute-git-dir"], cwd);
    const ref = `refs/heads/${MANIFEST_BRANCH}`;
    const remoteLine = yield* checkedCommand("git", ["ls-remote", "--heads", "origin", ref], cwd);
    const previous = remoteLine.split(/\s+/)[0];
    const parents = previous ? ["-p", previous] : [];

    if (previous) {
      yield* checkedCommand("git", ["fetch", "--no-tags", "origin", previous], cwd);
      const published = yield* runCommand("git", ["show", `${previous}:manifest.json`], cwd);

      if (published.exitCode === 0) {
        const parsed = Schema.decodeUnknownOption(previousManifest)(published.stdout);

        if (Option.isSome(parsed) && parsed.value.commit !== sha) {
          const ancestor = yield* runCommand("git", ["merge-base", "--is-ancestor", sha, parsed.value.commit], cwd);

          if (ancestor.exitCode === 0) {
            yield* Console.log(`Skipping manifest update: ${parsed.value.commit} is already newer than ${sha}.`);
            return;
          }
        }
      }
    }

    const workDir = yield* fs.makeTempDirectoryScoped({ prefix: "composio-manifest-branch-" });

    yield* fs.copyFile(manifestPath, path.join(workDir, "manifest.json"));
    const gitOptions = {
      cwd: workDir,
      env: { GIT_DIR: gitDir, GIT_WORK_TREE: workDir, GIT_INDEX_FILE: path.join(workDir, ".index") },
    };

    yield* checkedCommand("git", ["add", "--force", "--", "manifest.json"], gitOptions);
    const tree = yield* checkedCommand("git", ["write-tree"], gitOptions);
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
    const lease = previous ? [`--force-with-lease=${ref}:${previous}`] : [];

    yield* checkedCommand("git", ["push", ...lease, "origin", `${commit}:${ref}`], cwd);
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
    const outDir = yield* fs.makeTempDirectoryScoped({ prefix: "composio-skill-publish-" });
    const manifest = yield* buildSkillBundles({
      root: repoRoot,
      outDir,
      commit: sha,
      baseDownloadUrl: `https://github.com/${repository}/releases/download/${tag}`,
    });

    yield* Console.log(`Built ${Object.keys(manifest.variants).length} skill bundle(s) for ${tag}.`);

    yield* publishReleaseAssets(tag, sha, outDir);
    const manifestPath = path.join(outDir, "manifest.json");

    yield* Schema.decodeUnknownEffect(skillManifest)(yield* fs.readFileString(manifestPath));
    yield* updateManifestBranch(repoRoot, sha, manifestPath);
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
  BunRuntime.runMain(main.pipe(Effect.provide(BunServices.layer)));
}
