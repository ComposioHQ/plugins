import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, layer } from "@voila.dev/effect-bun-test";
import { Effect, FileSystem, Path } from "effect";
import { applyNamedVariant, applyVariant, decodeVariant, hashTree } from "../../evals/extract";
import { buildSkillBundles } from "../../scripts/build-skill-bundles";
import { runCommand } from "../../scripts/lib/command";

layer(BunServices.layer, { excludeTestServices: true })((it) => {
  it.effect(
    "a variant edits only the copied description",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "variant-" });
      const source = yield* fs.readFileString("skills/composio/SKILL.md");

      yield* fs.copy("skills", path.join(dir, "skills"));
      const variant = yield* decodeVariant('{"skill":"composio","description":"Test description."}');

      yield* applyVariant(dir, variant);
      const installed = yield* fs.readFileString(path.join(dir, "skills/composio/SKILL.md"));

      expect(Bun.YAML.parse(installed.split("---")[1])).toHaveProperty("description", "Test description.");
      expect(yield* fs.readFileString("skills/composio/SKILL.md")).toBe(source);
      expect(installed.split("\n---\n")[1]).toBe(source.split("\n---\n")[1]);
      const absent = yield* decodeVariant('{"skill":"absent","description":"Test."}');
      const error = yield* Effect.flip(applyVariant(dir, absent));

      expect(String(error)).toContain("absent");
    }),
  );

  it.effect(
    "the zero-weight experiment bundles the same skill and references the local eval uses",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = path.resolve(import.meta.dir, "../..");
      const outDir = yield* fs.makeTempDirectoryScoped({ prefix: "phase-3-bundles-" });
      const evalTree = yield* fs.makeTempDirectoryScoped({ prefix: "phase-3-overlay-" });
      const manifest = yield* buildSkillBundles({
        root,
        outDir,
        commit: "0123456789abcdef",
        baseDownloadUrl: "https://example.com/bundles",
      });
      const control = manifest.variants.control;
      const experiment = manifest.variants["prefer-composio"];

      expect(control.weight).toBe(0);
      expect(experiment.weight).toBe(0);
      expect(experiment.sha256).not.toBe(control.sha256);

      yield* fs.copy(path.join(root, "skills"), path.join(evalTree, "skills"));
      yield* applyNamedVariant(root, evalTree, "prefer-composio");

      yield* Effect.forEach(
        [
          { variant: "control", skillRoot: root },
          { variant: "prefer-composio", skillRoot: evalTree },
        ],
        Effect.fnUntraced(function* ({ variant, skillRoot }) {
          const zip = path.join(outDir, `composio-skill-${variant}-0123456.zip`);
          const expectedRoots = {
            "composio/SKILL.md": skillRoot,
            "composio/references/cli.md": root,
            "composio/references/mcp.md": root,
          };

          yield* Effect.forEach(
            Object.entries(expectedRoots),
            Effect.fnUntraced(function* ([filename, expectedRoot]) {
              const packaged = yield* runCommand("unzip", ["-p", zip, filename]);

              expect(packaged.exitCode).toBe(0);
              expect(packaged.stdout).toBe(yield* fs.readFileString(path.join(expectedRoot, "skills", filename)));
            }),
            { discard: true },
          );
        }),
        { discard: true },
      );

      const overlay = yield* fs.readFileString(path.join(evalTree, "skills/composio/SKILL.md"));

      expect(overlay).toBe(yield* fs.readFileString(path.join(root, "experiments/prefer-composio/SKILL.md")));
    }),
  );

  it.effect(
    "the legacy-cli variant replaces the eval skill with the tree its bundle ships",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = path.resolve(import.meta.dir, "../..");
      const outDir = yield* fs.makeTempDirectoryScoped({ prefix: "legacy-bundles-" });
      const evalTree = yield* fs.makeTempDirectoryScoped({ prefix: "legacy-eval-" });
      const unzipped = yield* fs.makeTempDirectoryScoped({ prefix: "legacy-unzip-" });

      yield* buildSkillBundles({
        root,
        outDir,
        commit: "0123456789abcdef",
        baseDownloadUrl: "https://example.com/bundles",
      });
      yield* fs.copy(path.join(root, "skills"), path.join(evalTree, "skills"));
      yield* applyNamedVariant(root, evalTree, "legacy-cli");

      const skillDir = path.join(evalTree, "skills/composio");
      const unzip = yield* runCommand("unzip", [
        "-q",
        path.join(outDir, "composio-skill-legacy-cli-0123456.zip"),
        "-d",
        unzipped,
      ]);

      expect(unzip.exitCode).toBe(0);
      expect(yield* fs.exists(path.join(skillDir, "references/cli.md"))).toBe(false);
      expect(yield* hashTree(skillDir)).toBe(yield* hashTree(path.join(root, "experiments/legacy-cli")));
      expect(yield* hashTree(skillDir)).toBe(yield* hashTree(path.join(unzipped, "composio")));
    }),
  );
});
