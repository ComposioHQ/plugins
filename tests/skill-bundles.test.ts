import * as BunServices from "@effect/platform-bun/BunServices";
import { Effect, FileSystem, Path } from "effect";
import { expect, layer } from "@voila.dev/effect-bun-test";
import { buildSkillBundles } from "../scripts/build-skill-bundles";
import { runCommand } from "../scripts/lib/command";

layer(BunServices.layer, { excludeTestServices: true })("buildSkillBundles", (it) => {
  it.effect(
    "gives v1 clients the stable bundle at full weight and v2 clients no experiment",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { join, resolve } = yield* Path.Path;
      const repoRoot = resolve(import.meta.dir, "..");
      const outDir = yield* fs.makeTempDirectoryScoped({ prefix: "composio-bundles-out-" });
      const commit = "abcdef1234567890abcdef1234567890abcdef12";
      const { v1, v2 } = yield* buildSkillBundles({
        root: repoRoot,
        outDir,
        commit,
        baseDownloadUrl: "https://github.com/ComposioHQ/plugins/releases/download/skills-abcdef1/",
        generatedAt: "2026-12-09T00:00:00.000Z",
      });
      const zipPath = join(outDir, "composio-skill-legacy-cli-abcdef1.zip");
      const sha256 = new Bun.CryptoHasher("sha256").update(yield* fs.readFile(zipPath)).digest("hex");
      const url =
        "https://github.com/ComposioHQ/plugins/releases/download/skills-abcdef1/composio-skill-legacy-cli-abcdef1.zip";

      expect(v1).toEqual({
        schemaVersion: 1,
        generatedAt: "2026-12-09T00:00:00.000Z",
        commit,
        defaultVariant: "legacy-cli",
        variants: expect.objectContaining({ "legacy-cli": { version: "0.1.0+abcdef1", weight: 100, url, sha256 } }),
      });
      expect(
        Object.entries(v1.variants)
          .filter(([name]) => name !== "legacy-cli")
          .map(([, variant]) => variant.weight),
      ).toEqual([0, 0]);
      expect(v2).toEqual({
        schemaVersion: 2,
        commit,
        stable: { variant: "legacy-cli", sha256, url },
        bundles: {},
        experiment: null,
      });
      expect(JSON.parse(yield* fs.readFileString(join(outDir, "manifest.json")))).toEqual(v1);
      expect(JSON.parse(yield* fs.readFileString(join(outDir, "manifest.v2.json")))).toEqual(v2);
    }),
  );

  it.effect(
    "gives unchanged skill content the same bundle sha256 whatever its file times and modes",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { join, resolve } = yield* Path.Path;
      const repoRoot = resolve(import.meta.dir, "..");
      const fakeRepo = yield* fs.makeTempDirectoryScoped({ prefix: "composio-bundles-repo-" });
      const skill = join(fakeRepo, "skills", "composio");

      yield* fs.copy(join(repoRoot, "package.json"), join(fakeRepo, "package.json"));
      yield* fs.copy(join(repoRoot, "skills"), join(fakeRepo, "skills"));
      yield* fs.makeDirectory(join(fakeRepo, "experiments"));
      yield* fs.writeFileString(
        join(fakeRepo, "experiments", "skills.json"),
        JSON.stringify({ stable: "control", variants: { control: {} }, experiment: null }),
      );

      const build = (commit: string) =>
        fs
          .makeTempDirectoryScoped({ prefix: "composio-bundles-out-" })
          .pipe(
            Effect.flatMap((outDir) =>
              buildSkillBundles({ root: fakeRepo, outDir, commit, baseDownloadUrl: "https://example.test/releases" }),
            ),
          );

      const first = yield* build("1111111aaaaaaa");

      yield* Effect.forEach(
        yield* fs.readDirectory(skill, { recursive: true }),
        (entry) => fs.utimes(join(skill, entry), new Date("2020-02-02T02:02:02Z"), new Date("2020-02-02T02:02:02Z")),
        { discard: true },
      );
      yield* fs.chmod(join(skill, "SKILL.md"), 0o600);
      // Zip stores times at two-second resolution, so a rebuild inside the same window would hide a time leak.
      yield* Effect.sleep("2100 millis");
      const second = yield* build("2222222bbbbbbb");

      expect(second.v2.stable.url).not.toBe(first.v2.stable.url);
      expect(second.v2.stable.sha256).toBe(first.v2.stable.sha256);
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
          stable: "control",
          variants: { control: {}, "web-first": { overlay: "experiments/web-first" } },
          experiment: {
            id: "2026-12-web-first",
            coverage: 500,
            arms: [
              { variant: "control", weight: 1 },
              { variant: "web-first", weight: 1 },
            ],
          },
        }),
      );

      const { v1, v2 } = yield* buildSkillBundles({
        root: fakeRepo,
        outDir,
        commit: "1234567abcdef1234567abcdef1234567abcdef1",
        baseDownloadUrl: "https://example.test/releases",
      });

      expect(Object.fromEntries(Object.entries(v1.variants).map(([name, variant]) => [name, variant.weight]))).toEqual({
        control: 100,
        "web-first": 0,
      });
      expect(v2.experiment).toEqual({
        id: "2026-12-web-first",
        coverage: 500,
        buckets: 10_000,
        arms: [
          { variant: "control", weight: 1 },
          { variant: "web-first", weight: 1 },
        ],
      });
      expect(Object.keys(v2.bundles).sort()).toEqual(["control", "web-first"]);
      expect(v2.bundles.control).toEqual({ sha256: v2.stable.sha256, url: v2.stable.url });
      expect(v2.bundles.control.sha256).not.toBe(v2.bundles["web-first"].sha256);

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
            JSON.stringify({ stable: "snapshot", variants: { control: {}, snapshot: variant }, experiment: null }),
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
          stable: "both",
          variants: { both: { overlay: "experiments/both", skill: "experiments/both" } },
          experiment: null,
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
        JSON.stringify({ stable: "control", variants: { control: { overlay: "../outside" } }, experiment: null }),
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
    "rejects inherited Object prototype keys as stable or arm variants and invalid overlay frontmatter",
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

      yield* Effect.forEach(
        [
          { stable: "constructor", variants: { control: {} }, experiment: null },
          {
            stable: "control",
            variants: { control: {} },
            experiment: { id: "2026-12-proto", coverage: 100, arms: [{ variant: "constructor", weight: 1 }] },
          },
        ],
        Effect.fnUntraced(function* (config) {
          yield* fs.writeFileString(join(fakeRepo, "experiments", "skills.json"), JSON.stringify(config));
          const error = yield* Effect.flip(
            buildSkillBundles({
              root: fakeRepo,
              outDir,
              commit: "1234567abcdef1234567abcdef1234567abcdef1",
              baseDownloadUrl: "https://example.test/releases",
            }),
          );

          expect(error.message).toContain("not defined in variants");
        }),
        { discard: true },
      );

      yield* fs.writeFileString(
        join(fakeRepo, "experiments", "skills.json"),
        JSON.stringify({
          stable: "control",
          variants: { control: { overlay: "experiments/bad-md" } },
          experiment: null,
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
