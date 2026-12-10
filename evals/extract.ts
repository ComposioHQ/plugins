import { createHash } from "node:crypto";
import { Effect, FileSystem, Path, Schema, Stream, type PlatformError } from "effect";
import { ChildProcess } from "effect/process";
import { buildReleaseTree } from "../scripts/build-release-tree";
import { readSkillExperiments, SkillSource } from "../scripts/build-skill-bundles";
import { copyStaticTree } from "../scripts/lib/static-tree";
import { validName } from "../src/authoring/new-skill";
import { EvalSnapshotError, EvalUsageError } from "./errors";
import { capture } from "../src/process";

export const extract = (root: string, dest: string, ref?: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      if (!ref) return yield* buildReleaseTree(root, dest);

      const fs = yield* FileSystem.FileSystem;

      const git = (args: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          const result = yield* capture(ChildProcess.make("git", ["-C", root, ...args]), 64 * 1024 * 1024);

          if (result.exitCode !== 0)
            return yield* new EvalSnapshotError({ message: result.stderr.toString().trim() || "git failed" });

          return result.stdout;
        });

      const sha = (yield* git(["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"])).toString().trim();
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "plugin-ref-" });
      const archive = yield* git(["archive", sha]);
      const unpacked = yield* capture(
        ChildProcess.make("tar", ["-xf", "-", "-C", directory], {
          stdin: Stream.make(archive),
        }),
        1024 * 1024,
      );

      if (unpacked.exitCode !== 0)
        return yield* new EvalSnapshotError({ message: unpacked.stderr.toString().trim() || "tar failed" });

      return yield* buildReleaseTree(directory, dest);
    }),
  );

export const hashTree = (root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const hash = createHash("sha256");

    const walk = (directory: string): Effect.Effect<void, PlatformError.PlatformError> =>
      Effect.gen(function* () {
        const names = yield* fs.readDirectory(path.join(root, directory));

        for (const name of names.sort()) {
          const relative = path.join(directory, name);
          const file = path.join(root, relative);
          const { type } = yield* fs.stat(file);

          if (type === "Directory") yield* walk(relative);
          else {
            const bytes = yield* fs.readFile(file);

            hash.update(relative).update("\0").update(createHash("sha256").update(bytes).digest());
          }
        }
      });

    yield* walk("");
    return hash.digest("hex");
  });

const Variant = Schema.Struct({
  skill: Schema.String.check(Schema.makeFilter(validName)),
  description: Schema.String.check(
    Schema.isMaxLength(1024),
    Schema.makeFilter((text) => !!text.trim()),
  ),
}).pipe(Schema.brand("EvalVariant"));
export const decodeVariant = Schema.decodeUnknownEffect(Schema.fromJsonString(Variant));
const decodeFrontmatter = Schema.decodeUnknownEffect(Schema.Struct({ name: Schema.String }));

export const applyVariant = (root: string, variant: typeof Variant.Type) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const file = path.join(root, "skills", variant.skill, "SKILL.md");
    const text = yield* fs.readFileString(file);
    const header = /^---\r?\n([\s\S]*?)\r?\n---(?=\r?\n|$)/.exec(text);

    if (!header) return yield* new EvalSnapshotError({ message: "Missing skill frontmatter in " + file });

    const parsed = yield* Effect.try({
      try: () => Bun.YAML.parse(header[1]),
      catch: (cause) => new EvalSnapshotError({ message: "Invalid skill frontmatter in " + file, cause }),
    });
    const fields = yield* decodeFrontmatter(parsed).pipe(
      Effect.mapError((cause) => new EvalSnapshotError({ message: "Invalid skill frontmatter in " + file, cause })),
    );

    if (fields.name !== variant.skill)
      return yield* new EvalSnapshotError({ message: "Variant skill does not match " + file });

    yield* fs.writeFileString(
      file,
      `---\nname: ${fields.name}\ndescription: ${JSON.stringify(variant.description)}\n---` +
        text.slice(header[0].length),
    );
  });

export const applyNamedVariant = (root: string, snapshot: string, name: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const experiments = yield* readSkillExperiments(root);

    if (Object.hasOwn(experiments.variants, name)) {
      const skillDir = path.join(snapshot, "skills/composio");

      return yield* SkillSource.$match(experiments.variants[name].source, {
        Base: () => Effect.void,
        Overlay: ({ path: overlay }) => copyStaticTree(overlay, skillDir),
        Skill: ({ path: tree }) =>
          fs.remove(skillDir, { recursive: true }).pipe(Effect.andThen(copyStaticTree(tree, skillDir))),
      });
    }

    const file = path.join(root, "evals/scenarios/composio-triggers/variants", name + ".json");
    const variant = yield* fs.readFileString(file).pipe(
      Effect.flatMap(decodeVariant),
      Effect.mapError((cause) => new EvalUsageError({ message: "Invalid skill description variant: " + file, cause })),
    );

    yield* applyVariant(snapshot, variant);
  });
