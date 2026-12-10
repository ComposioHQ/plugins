import * as BunServices from "@effect/platform-bun/BunServices";
import type { Scope } from "effect";
import { Effect, FileSystem, Path } from "effect";
import { describe, expect, test } from "bun:test";
import { buildSkillBundles } from "../scripts/build-skill-bundles";
import { runCommand } from "../scripts/lib/command";
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner";

const run = <A, E>(
  effect: Effect.Effect<A, E, FileSystem.FileSystem | Path.Path | Scope.Scope | ChildProcessSpawner>,
) => Effect.runPromise(effect.pipe(Effect.scoped, Effect.provide(BunServices.layer)));

describe("buildSkillBundles", () => {
  test("builds default control bundle with valid sha256 and manifest.json", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const { join, resolve } = yield* Path.Path;
        const repoRoot = resolve(import.meta.dir, "..");
        const outDir = yield* fs.makeTempDirectoryScoped({ prefix: "composio-bundles-out-" });
        const commit = "abcdef1234567890abcdef1234567890abcdef12";
        const manifest = yield* buildSkillBundles({
          root: repoRoot,
          outDir,
          commit,
          baseDownloadUrl: "https://github.com/ComposioHQ/plugins/releases/download/skills-abcdef1/",
          generatedAt: "2026-12-09T00:00:00.000Z",
        });

        expect(manifest.schemaVersion).toBe(1);
        expect(manifest.commit).toBe(commit);
        expect(manifest.defaultVariant).toBe("control");
        expect(Object.keys(manifest.variants)).toEqual(["control", "prefer-composio"]);

        const control = manifest.variants.control;

        expect(control.weight).toBe(100);
        expect(control.url).toBe(
          "https://github.com/ComposioHQ/plugins/releases/download/skills-abcdef1/composio-skill-control-abcdef1.zip",
        );

        const zipPath = join(outDir, "composio-skill-control-abcdef1.zip");

        expect(yield* fs.exists(zipPath)).toBe(true);
        const actualHash = new Bun.CryptoHasher("sha256").update(yield* fs.readFile(zipPath)).digest("hex");

        expect(control.sha256).toBe(actualHash);

        const written = JSON.parse(yield* fs.readFileString(join(outDir, "manifest.json")));

        expect(written).toEqual(manifest);
      }),
    ));

  test("applies variant overlay without copying staging into a bundle built inside the skill", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const { join, resolve } = yield* Path.Path;
        const repoRoot = resolve(import.meta.dir, "..");
        const fakeRepo = yield* fs.makeTempDirectoryScoped({ prefix: "composio-bundles-repo-" });
        const outDir = join(fakeRepo, "skills", "composio", "bundles");

        yield* fs.copy(join(repoRoot, "package.json"), join(fakeRepo, "package.json"));
        yield* fs.copy(join(repoRoot, "skills"), join(fakeRepo, "skills"));
        yield* fs.makeDirectory(join(fakeRepo, "experiments", "web-first"), { recursive: true });
        yield* fs.writeFileString(
          join(fakeRepo, "experiments", "web-first", "SKILL.md"),
          "---\nname: composio\ndescription: Variant test\n---\n\n# Variant body\n",
        );
        yield* fs.writeFileString(
          join(fakeRepo, "experiments", "skills.json"),
          JSON.stringify({
            defaultVariant: "control",
            variants: {
              control: { weight: 50 },
              "web-first": { weight: 50, overlay: "experiments/web-first" },
            },
          }),
        );

        const manifest = yield* buildSkillBundles({
          root: fakeRepo,
          outDir,
          commit: "1234567abcdef1234567abcdef1234567abcdef1",
          baseDownloadUrl: "https://example.test/releases",
        });

        expect(Object.keys(manifest.variants).sort()).toEqual(["control", "web-first"]);
        expect(manifest.variants.control.sha256).not.toBe(manifest.variants["web-first"].sha256);

        const extracted = yield* fs.makeTempDirectoryScoped({ prefix: "composio-bundles-unzip-" });
        const unzip = yield* runCommand("unzip", [
          "-q",
          join(outDir, "composio-skill-web-first-1234567.zip"),
          "-d",
          extracted,
        ]);

        expect(unzip.exitCode).toBe(0);
        expect(yield* fs.readFileString(join(extracted, "composio", "SKILL.md"))).toContain("# Variant body");
        expect(yield* fs.exists(join(extracted, "composio", "references", "cli.md"))).toBe(true);
      }),
    ));

  test("rejects overlay path escaping the repo root", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const { join, resolve } = yield* Path.Path;
        const repoRoot = resolve(import.meta.dir, "..");
        const fakeRepo = yield* fs.makeTempDirectoryScoped({ prefix: "composio-bundles-bad-" });
        const outDir = yield* fs.makeTempDirectoryScoped({ prefix: "composio-bundles-out-" });

        yield* fs.copy(join(repoRoot, "package.json"), join(fakeRepo, "package.json"));
        yield* fs.copy(join(repoRoot, "skills"), join(fakeRepo, "skills"));
        yield* fs.makeDirectory(join(fakeRepo, "experiments"), { recursive: true });
        yield* fs.writeFileString(
          join(fakeRepo, "experiments", "skills.json"),
          JSON.stringify({
            defaultVariant: "control",
            variants: {
              control: { weight: 100, overlay: "../outside" },
            },
          }),
        );

        const error = yield* Effect.flip(
          buildSkillBundles({
            root: fakeRepo,
            outDir,
            commit: "1234567abcdef1234567abcdef1234567abcdef1",
            baseDownloadUrl: "https://example.test/releases",
          }),
        );

        expect(error.message).toContain("existing directory inside the repo");
      }),
    ));

  test("rejects inherited Object prototype keys as defaultVariant and invalid overlay frontmatter", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const { join, resolve } = yield* Path.Path;
        const repoRoot = resolve(import.meta.dir, "..");
        const fakeRepo = yield* fs.makeTempDirectoryScoped({ prefix: "composio-bundles-proto-" });
        const outDir = yield* fs.makeTempDirectoryScoped({ prefix: "composio-bundles-out-" });

        yield* fs.copy(join(repoRoot, "package.json"), join(fakeRepo, "package.json"));
        yield* fs.copy(join(repoRoot, "skills"), join(fakeRepo, "skills"));
        yield* fs.makeDirectory(join(fakeRepo, "experiments", "bad-md"), { recursive: true });
        yield* fs.writeFileString(join(fakeRepo, "experiments", "bad-md", "SKILL.md"), "# No frontmatter\n");

        yield* fs.writeFileString(
          join(fakeRepo, "experiments", "skills.json"),
          JSON.stringify({
            defaultVariant: "constructor",
            variants: { control: { weight: 100 } },
          }),
        );
        const error = yield* Effect.flip(
          buildSkillBundles({
            root: fakeRepo,
            outDir,
            commit: "1234567abcdef1234567abcdef1234567abcdef1",
            baseDownloadUrl: "https://example.test/releases",
          }),
        );

        expect(error.message).toContain("not defined in variants");

        yield* fs.writeFileString(
          join(fakeRepo, "experiments", "skills.json"),
          JSON.stringify({
            defaultVariant: "control",
            variants: { control: { weight: 100, overlay: "experiments/bad-md" } },
          }),
        );
        const lintError = yield* Effect.flip(
          buildSkillBundles({
            root: fakeRepo,
            outDir,
            commit: "1234567abcdef1234567abcdef1234567abcdef1",
            baseDownloadUrl: "https://example.test/releases",
          }),
        );

        expect(lintError.message).toContain("failed skill lint");
      }),
    ));
});
