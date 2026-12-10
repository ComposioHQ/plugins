import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Console, Effect, FileSystem, Path, Schema, Stdio } from "effect";
import { stableVersion } from "../src/manifests/check";
import { checkedCommand, runCommand } from "./lib/command";

class ReleaseFailed extends Schema.TaggedError<ReleaseFailed>()("ReleaseFailed", {
  message: Schema.String,
}) {}

const releasePackage = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.NonEmptyString,
    version: Schema.String.check(Schema.isPattern(stableVersion)),
  }),
);
const packageVersion = Schema.fromJsonString(Schema.Struct({ version: Schema.String }));
const packResult = Schema.fromJsonString(
  Schema.Tuple([
    Schema.Struct({
      integrity: Schema.NonEmptyString,
      filename: Schema.NonEmptyString,
    }),
  ]),
);
const integrityResult = Schema.fromJsonString(
  Schema.Union([Schema.NonEmptyString, Schema.NonEmptyArray(Schema.NonEmptyString)]),
);

const ensureRelease = (tag: string) =>
  Effect.gen(function* () {
    const existing = yield* runCommand("gh", ["release", "view", tag]);

    if (existing.exitCode !== 0) {
      yield* Console.log(
        yield* checkedCommand("gh", ["release", "create", tag, "--verify-tag", "--title", tag, "--generate-notes"]),
      );
    }
  });

const publishRelease = (directory: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const tree = path.resolve(directory);
    const { name, version } = yield* Schema.decodeUnknownEffect(releasePackage)(
      yield* fs.readFileString(path.join(tree, "package.json")),
    );
    const tag = `v${version}`;
    const sha = yield* checkedCommand("git", ["rev-parse", "HEAD"]);
    const remoteTag = (yield* checkedCommand("git", ["ls-remote", "--refs", "origin", `refs/tags/${tag}`])).split(
      "\t",
    )[0];

    if (remoteTag) {
      if (remoteTag === sha) yield* ensureRelease(tag);

      yield* Console.log(`${tag} already exists. Skipping publication.`);
      return;
    }

    const work = yield* fs.makeTempDirectoryScoped({ prefix: "composio-publish-release-" });
    const ref = "refs/heads/release";
    const previous = (yield* checkedCommand("git", ["ls-remote", "--heads", "origin", ref])).split("\t")[0];
    const parents = previous ? ["-p", previous] : [];

    if (previous) {
      yield* checkedCommand("git", ["fetch", "--no-tags", "origin", previous]);
      const published = yield* checkedCommand("git", ["show", `${previous}:package.json`]);
      const { version: previousVersion } = yield* Schema.decodeUnknownEffect(packageVersion)(published);

      if (Bun.semver.order(version, previousVersion) <= 0) {
        return yield* new ReleaseFailed({ message: `${version} does not advance release ${previousVersion}.` });
      }
    }

    // An npm publish can succeed before a Git push fails. Resume only for identical bytes.
    const packed = yield* checkedCommand("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", work], {
      cwd: tree,
    });
    const [{ integrity, filename }] = yield* Schema.decodeUnknownEffect(packResult)(packed);
    const packageId = `${name}@${version}`;
    const existing = yield* runCommand("npm", ["view", packageId, "dist.integrity", "--json"]);

    if (existing.exitCode === 0) {
      const result = yield* Schema.decodeUnknownEffect(integrityResult)(existing.stdout);
      const publishedIntegrity = typeof result === "string" ? result : result[0];

      if (publishedIntegrity !== integrity) {
        return yield* new ReleaseFailed({ message: `${packageId} exists on npm with different contents.` });
      }
    } else if (existing.stderr.includes("E404") || existing.stdout.includes("E404")) {
      yield* Console.log(
        yield* checkedCommand("npm", ["publish", path.join(work, filename), "--ignore-scripts", "--access", "public"]),
      );
    } else {
      return yield* new ReleaseFailed({ message: existing.stderr.trim() || `npm view failed for ${packageId}.` });
    }

    const gitDir = yield* checkedCommand("git", ["rev-parse", "--absolute-git-dir"]);
    const gitOptions = {
      cwd: tree,
      env: { GIT_DIR: gitDir, GIT_WORK_TREE: tree, GIT_INDEX_FILE: path.join(work, "index") },
    };

    yield* checkedCommand("git", ["add", "--force", "--", "."], gitOptions);
    const treeSha = yield* checkedCommand("git", ["write-tree"], gitOptions);
    const commit = yield* checkedCommand(
      "git",
      [
        "-c",
        "user.name=github-actions",
        "-c",
        "user.email=41898282+github-actions[bot]@users.noreply.github.com",
        "commit-tree",
        treeSha,
        ...parents,
        "-m",
        `Release ${tag}`,
      ],
      gitOptions,
    );

    yield* checkedCommand("git", [
      "push",
      "--atomic",
      `--force-with-lease=${ref}:${previous}`,
      "origin",
      `${commit}:${ref}`,
      `${sha}:refs/tags/${tag}`,
    ]);
    yield* ensureRelease(tag);
  }).pipe(Effect.scoped);

const main = Effect.gen(function* () {
  const [directory] = yield* (yield* Stdio.Stdio).args;

  if (!directory) {
    return yield* new ReleaseFailed({ message: "Pass the verified plugin-only directory" });
  }

  yield* publishRelease(directory);
});

if (import.meta.main) {
  BunRuntime.runMain(main.pipe(Effect.provide(BunServices.layer)));
}
