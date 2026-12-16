import { expect, layer } from "@voila.dev/effect-bun-test";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Config, Effect, FileSystem, Path, Schema } from "effect";
import { harnesses } from "../src/harness/registry";
import { checkManifests } from "../src/manifests/check";
import { buildReleaseTree } from "../scripts/build-release-tree";
import { checkedCommand, runCommand } from "../scripts/lib/command";

const manifestVersion = Schema.fromJsonString(Schema.Struct({ version: Schema.String }));

layer(BunServices.layer, { excludeTestServices: true })((it) => {
  it.effect(
    "version bump updates all manifests together and rejects an equal or lower version",
    Effect.fnUntraced(function* () {
      const path = yield* Path.Path;
      const fs = yield* FileSystem.FileSystem;
      const repo = path.join(import.meta.dir, "..");
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "composio-release-" });

      yield* buildReleaseTree(repo, root);

      const run = (version: string) =>
        runCommand(process.execPath, [path.join(repo, "scripts/set-version.ts"), version], { cwd: root });

      const bumped = yield* run("2.3.4");

      expect(bumped.stderr).toBe("");
      expect(bumped.exitCode).toBe(0);

      yield* Effect.forEach(
        harnesses,
        Effect.fnUntraced(function* (host) {
          const contents = yield* fs.readFileString(path.join(root, host.manifest));

          expect((yield* Schema.decodeUnknownEffect(manifestVersion)(contents)).version).toBe("2.3.4");
        }),
        { discard: true },
      );
      yield* checkManifests(root);
      yield* Effect.forEach(
        ["2.3.4", "1.0.0", "02.4.0", "3.0.x"],
        Effect.fnUntraced(function* (value) {
          expect((yield* run(value)).exitCode).toBe(1);
        }),
        { discard: true },
      );
    }),
  );

  it.effect(
    "built plugin contains each registered input and excludes development files",
    Effect.fnUntraced(function* () {
      const path = yield* Path.Path;
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "composio-release-" });

      yield* buildReleaseTree(path.join(import.meta.dir, ".."), root);
      yield* checkManifests(root);

      const registered = harnesses.flatMap((host) => [
        host.manifest,
        ...host.marketplaces,
        host.skills,
        ...host.rules,
        ...(host.mcp ? [host.mcp.file] : []),
      ]);
      const development = [
        "src",
        "scripts",
        "tests",
        "evals",
        "tools",
        ".agents/skills",
        ".github",
        "node_modules",
        ".git",
      ];
      const missing = yield* Effect.filter(registered, (entry) =>
        Effect.map(fs.exists(path.join(root, entry)), (exists) => !exists),
      );
      const included = yield* Effect.filter(development, (entry) => fs.exists(path.join(root, entry)));

      expect(missing).toEqual([]);
      expect(included).toEqual([]);
      const pkg = JSON.parse(yield* fs.readFileString(path.join(root, "package.json")));

      expect(Object.keys(pkg).sort()).toEqual([
        "description",
        "keywords",
        "license",
        "name",
        "pi",
        "repository",
        "version",
      ]);
      expect(pkg.pi).toEqual({ skills: ["./skills"] });
    }),
  );

  it.effect(
    "release packaging drops Pi extensions and source package scripts",
    Effect.fnUntraced(function* () {
      const path = yield* Path.Path;
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "composio-release-" });
      const source = path.join(root, "source");
      const release = path.join(root, "release");

      yield* buildReleaseTree(path.join(import.meta.dir, ".."), source);
      const manifest = path.join(source, "package.json");
      const original = JSON.parse(yield* fs.readFileString(manifest));

      yield* fs.writeFileString(
        manifest,
        JSON.stringify({
          ...original,
          scripts: { prepare: "bun scripts/prepare.ts" },
          pi: { ...original.pi, extensions: ["./extension.ts"] },
        }),
      );
      yield* buildReleaseTree(source, release);
      expect(JSON.parse(yield* fs.readFileString(path.join(release, "package.json")))).toEqual(original);
      yield* checkManifests(release);
    }),
  );

  const publicationFixture = Effect.fnUntraced(function* () {
    const path = yield* Path.Path;
    const fs = yield* FileSystem.FileSystem;
    const repo = path.join(import.meta.dir, "..");
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "composio-release-" });
    const remote = path.join(root, "remote.git");
    const work = path.join(root, "work");
    const release = path.join(root, "release");

    yield* fs.makeDirectory(work);
    yield* buildReleaseTree(repo, release);

    const git = (...args: string[]) => checkedCommand("git", args, { cwd: work });

    yield* git("init", "--bare", remote);
    yield* git("init");
    yield* git(
      "-c",
      "user.name=test",
      "-c",
      "user.email=test@invalid",
      "commit",
      "--no-gpg-sign",
      "--allow-empty",
      "-m",
      "init",
    );
    yield* git("remote", "add", "origin", remote);
    const pkg = yield* Schema.decodeUnknownEffect(manifestVersion)(
      yield* fs.readFileString(path.join(release, "package.json")),
    );
    const bin = path.join(root, "bin");

    yield* fs.makeDirectory(bin);
    yield* fs.writeFileString(path.join(bin, "gh"), "#!/bin/sh\ntest \"$1 $2\" = 'release view'\n", { mode: 0o755 });
    const searchPath = yield* Config.String("PATH");
    const actualNpm = Bun.which("npm");

    expect(actualNpm).not.toBeNull();
    const publish = runCommand("bash", [path.join(repo, "scripts/publish-release.sh"), release], {
      cwd: work,
      env: { PATH: bin + ":" + searchPath, ACTUAL_NPM: actualNpm ?? undefined, TEST_ROOT: root },
    });

    return { root, bin, git, publish, tag: "v" + pkg.version };
  });

  it.effect(
    "a completed version tag skips npm publication",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { bin, git, publish, tag } = yield* publicationFixture();

      yield* git("tag", tag);
      yield* git("push", "origin", tag);
      yield* fs.writeFileString(path.join(bin, "npm"), "#!/bin/sh\necho 'Unexpected npm call' >&2\nexit 3\n", {
        mode: 0o755,
      });
      const result = yield* publish;

      expect(result.stderr).not.toContain("Unexpected npm call");
      expect(result.exitCode).toBe(0);
    }),
  );

  it.effect(
    "resumes a published npm tarball after an interrupted push",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { root, bin, git, publish, tag } = yield* publicationFixture();
      const hook = path.join(root, "remote.git/hooks/pre-receive");

      yield* fs.writeFileString(hook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
      yield* fs.writeFileString(
        path.join(bin, "npm"),
        `#!/bin/sh
set -eu
case "$1" in
  pack) exec "$ACTUAL_NPM" "$@" ;;
  view) if test -f "$TEST_ROOT/published"; then cat "$TEST_ROOT/published"; else echo E404 >&2; exit 1; fi ;;
  publish)
    test ! -f "$TEST_ROOT/published"
    printf '"sha512-%s"\\n' "$(openssl dgst -sha512 -binary "$2" | openssl base64 -A)" > "$TEST_ROOT/published"
    ;;
  *) exit 2 ;;
esac
`,
        { mode: 0o755 },
      );
      expect((yield* publish).exitCode).toBe(1);
      expect(yield* fs.exists(path.join(root, "published"))).toBe(true);
      expect(yield* git("ls-remote", "--tags", "origin")).toBe("");
      yield* fs.remove(hook);
      const retried = yield* publish;

      expect(retried.stderr).toBe("");
      expect(retried.exitCode).toBe(0);
      expect(yield* git("ls-remote", "--tags", "origin")).toContain(tag);
      yield* git("fetch", "--quiet", "origin", "release");
      expect(yield* git("show", "FETCH_HEAD:skills/composio/SKILL.md")).toContain("name: composio");
      expect(yield* git("ls-tree", "--name-only", "FETCH_HEAD")).not.toContain("scripts");
    }),
  );
});
