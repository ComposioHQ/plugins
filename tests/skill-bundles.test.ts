import * as BunServices from "@effect/platform-bun/BunServices";
import { Effect, FileSystem, Path } from "effect";
import { expect, layer } from "@voila.dev/effect-bun-test";
import { buildSkillBundles } from "../scripts/build-skill-bundles";
import { runCommand } from "../scripts/lib/command";

layer(BunServices.layer, { excludeTestServices: true })("buildSkillBundles", (it) => {
  it.effect(
    "builds the default variant bundle with valid sha256 and manifest.json",
    Effect.fnUntraced(function* () {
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
      expect(manifest.defaultVariant).toBe("legacy-cli");
      expect(Object.keys(manifest.variants)).toEqual(["control", "legacy-cli", "prefer-composio"]);
      expect(manifest.variants.control.weight).toBe(0);
      expect(manifest.variants["prefer-composio"].weight).toBe(0);

      const legacy = manifest.variants["legacy-cli"];

      expect(legacy.weight).toBe(100);
      expect(legacy.url).toBe(
        "https://github.com/ComposioHQ/plugins/releases/download/skills-abcdef1/composio-skill-legacy-cli-abcdef1.zip",
      );

      const zipPath = join(outDir, "composio-skill-legacy-cli-abcdef1.zip");

      expect(yield* fs.exists(zipPath)).toBe(true);
      const actualHash = new Bun.CryptoHasher("sha256").update(yield* fs.readFile(zipPath)).digest("hex");

      expect(legacy.sha256).toBe(actualHash);

      const written = JSON.parse(yield* fs.readFileString(join(outDir, "manifest.json")));

      expect(written).toEqual(manifest);
    }),
  );

  it.effect(
    "applies variant overlay without copying staging into a bundle built inside the skill",
    Effect.fnUntraced(function* () {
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
  );

  it.effect(
    "replaces the base skill with a skill variant and applies the entry size budget only to overlays",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { join, resolve } = yield* Path.Path;
      const repoRoot = resolve(import.meta.dir, "..");
      const fakeRepo = yield* fs.makeTempDirectoryScoped({ prefix: "composio-bundles-skill-" });
      const outDir = yield* fs.makeTempDirectoryScoped({ prefix: "composio-bundles-out-" });
      const snapshot = join(fakeRepo, "experiments", "snapshot");
      const entry = "---\nname: composio\ndescription: Snapshot test\n---\n\nSee [notes](references/notes.md).\n";
      const oversized = entry + "x".repeat(8_001);

      yield* fs.copy(join(repoRoot, "package.json"), join(fakeRepo, "package.json"));
      yield* fs.copy(join(repoRoot, "skills"), join(fakeRepo, "skills"));
      yield* fs.makeDirectory(join(snapshot, "references"), { recursive: true });
      yield* fs.writeFileString(join(snapshot, "SKILL.md"), oversized);
      yield* fs.writeFileString(join(snapshot, "references", "notes.md"), "# Notes\n");

      const build = (variant: { readonly skill: string } | { readonly overlay: string }) =>
        fs
          .writeFileString(
            join(fakeRepo, "experiments", "skills.json"),
            JSON.stringify({
              defaultVariant: "snapshot",
              variants: { control: { weight: 0 }, snapshot: { weight: 100, ...variant } },
            }),
          )
          .pipe(
            Effect.andThen(
              buildSkillBundles({
                root: fakeRepo,
                outDir,
                commit: "1234567abcdef1234567abcdef1234567abcdef1",
                baseDownloadUrl: "https://example.test/releases",
              }),
            ),
          );

      yield* build({ skill: "experiments/snapshot" });
      const zip = join(outDir, "composio-skill-snapshot-1234567.zip");
      const listing = yield* runCommand("unzip", ["-Z1", zip]);

      expect(listing.exitCode).toBe(0);
      expect(
        listing.stdout
          .split("\n")
          .filter((line) => line && !line.endsWith("/"))
          .sort(),
      ).toEqual(["composio/SKILL.md", "composio/references/notes.md"]);
      expect((yield* runCommand("unzip", ["-p", zip, "composio/SKILL.md"])).stdout).toBe(oversized);

      const overlayError = yield* Effect.flip(build({ overlay: "experiments/snapshot" }));

      expect(overlayError.message).toContain("failed skill lint");
      expect(overlayError.message).toContain(String(new TextEncoder().encode(oversized).length));
    }),
  );

  it.effect(
    "rejects a variant that sets both overlay and skill",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { join, resolve } = yield* Path.Path;
      const repoRoot = resolve(import.meta.dir, "..");
      const fakeRepo = yield* fs.makeTempDirectoryScoped({ prefix: "composio-bundles-both-" });
      const outDir = yield* fs.makeTempDirectoryScoped({ prefix: "composio-bundles-out-" });

      yield* fs.copy(join(repoRoot, "package.json"), join(fakeRepo, "package.json"));
      yield* fs.copy(join(repoRoot, "skills"), join(fakeRepo, "skills"));
      yield* fs.makeDirectory(join(fakeRepo, "experiments", "both"), { recursive: true });
      yield* fs.writeFileString(
        join(fakeRepo, "experiments", "skills.json"),
        JSON.stringify({
          defaultVariant: "both",
          variants: { both: { weight: 100, overlay: "experiments/both", skill: "experiments/both" } },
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

      expect(error.message).toContain("Set either overlay or skill on a variant, not both.");
    }),
  );

  it.effect(
    "rejects overlay path escaping the repo root",
    Effect.fnUntraced(function* () {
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
  );

  it.effect(
    "rejects inherited Object prototype keys as defaultVariant and invalid overlay frontmatter",
    Effect.fnUntraced(function* () {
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
  );
});
