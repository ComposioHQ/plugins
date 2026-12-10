import { Clock, Console, Data, Effect, FileSystem, Path, Schema } from "effect";
import { CliError, Command, Flag } from "effect/cli";
import pkg from "../package.json";
import { checkEntrySize, lintSkill } from "../src/authoring/lint";
import { checkedCommand } from "./lib/command";
import { copyStaticTree } from "./lib/static-tree";

const buildFlags = {
  out: Flag.String("out").pipe(Flag.withDescription("Output directory for bundles and manifest.json")),
  commit: Flag.String("commit").pipe(Flag.withDescription("Git commit SHA to stamp into the manifest")),
  baseUrl: Flag.String("base-url").pipe(Flag.withDescription("Base download URL for published bundles")),
};

class InvalidSkillBundle extends Schema.TaggedError<InvalidSkillBundle>()("InvalidSkillBundle", {
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

const variantName = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,63}$/));
const weight = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const experimentsConfig = Schema.fromJsonString(
  Schema.Struct({
    defaultVariant: variantName,
    variants: Schema.Record(
      variantName,
      Schema.Struct({
        weight,
        overlay: Schema.optionalKey(Schema.NonEmptyString),
        skill: Schema.optionalKey(Schema.NonEmptyString),
      }).check(
        Schema.makeFilter(
          (variant) =>
            variant.overlay === undefined ||
            variant.skill === undefined ||
            "Set either overlay or skill on a variant, not both.",
        ),
      ),
    ),
  }),
);

// Overlay copies files on top of skills/composio. Skill replaces skills/composio entirely.
export type SkillSource = Data.TaggedEnum<{
  Base: {};
  Overlay: { readonly path: string };
  Skill: { readonly path: string };
}>;
export const SkillSource = Data.taggedEnum<SkillSource>();

const packageVersion = Schema.fromJsonString(Schema.Struct({ version: Schema.String }));
const SKILL_DIR_NAME = "composio";

export const skillManifest = Schema.fromJsonString(
  Schema.Struct({
    schemaVersion: Schema.Literal(1),
    generatedAt: Schema.String,
    commit: Schema.String,
    defaultVariant: variantName,
    variants: Schema.Record(
      variantName,
      Schema.Struct({
        version: Schema.String,
        weight,
        url: Schema.String,
        sha256: Schema.String,
      }),
    ),
  }),
);
type SkillManifestVariant = (typeof skillManifest.Type.variants)[string];

export const readSkillExperiments = (root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const configPath = path.join(root, "experiments", "skills.json");
    const contents = yield* fs.readFileString(configPath);
    const config = yield* Schema.decodeUnknownEffect(experimentsConfig)(contents).pipe(
      Effect.mapError((cause) => new InvalidSkillBundle({ message: `${configPath}: ${cause.message}`, cause })),
    );

    if (!Object.hasOwn(config.variants, config.defaultVariant)) {
      return yield* new InvalidSkillBundle({
        message: `defaultVariant "${config.defaultVariant}" is not defined in variants.`,
      });
    }

    if (!Object.values(config.variants).some((variant) => variant.weight > 0)) {
      return yield* new InvalidSkillBundle({ message: "Total variant weight must be greater than 0." });
    }

    const canonicalRoot = yield* fs.realPath(root);

    const isOutside = (parent: string, target: string) => {
      const rel = path.relative(parent, target);

      return rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel);
    };

    const resolveDirectory = (name: string, key: "overlay" | "skill", relative: string) =>
      Effect.gen(function* () {
        const resolved = path.resolve(root, relative);

        if (isOutside(root, resolved) || !(yield* fs.exists(resolved))) {
          return yield* new InvalidSkillBundle({
            message: `Variant "${name}" ${key} must point to an existing directory inside the repo: ${relative}`,
          });
        }

        const canonical = yield* fs.realPath(resolved);

        if (isOutside(canonicalRoot, canonical) || (yield* fs.lstat(canonical)).type !== "Directory") {
          return yield* new InvalidSkillBundle({
            message: `Variant "${name}" ${key} resolves outside the repo or is not a directory: ${relative}`,
          });
        }

        return resolved;
      });

    const decodeSource = (name: string, { overlay, skill }: (typeof config.variants)[string]) => {
      if (overlay !== undefined)
        return resolveDirectory(name, "overlay", overlay).pipe(Effect.map((path) => SkillSource.Overlay({ path })));

      if (skill !== undefined)
        return resolveDirectory(name, "skill", skill).pipe(Effect.map((path) => SkillSource.Skill({ path })));

      return Effect.succeed(SkillSource.Base());
    };

    const variants: Record<string, { readonly weight: number; readonly source: SkillSource }> = {};

    for (const [name, variant] of Object.entries(config.variants)) {
      variants[name] = { weight: variant.weight, source: yield* decodeSource(name, variant) };
    }

    return { defaultVariant: config.defaultVariant, variants };
  });

export const buildSkillBundles = (options: {
  readonly root: string;
  readonly outDir: string;
  readonly commit: string;
  readonly baseDownloadUrl: string;
  readonly generatedAt?: string;
}) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = path.resolve(options.root);
    const outDir = path.resolve(options.outDir);
    const baseSkillDir = path.join(root, "skills", SKILL_DIR_NAME);

    if (!(yield* fs.exists(path.join(baseSkillDir, "SKILL.md")))) {
      return yield* new InvalidSkillBundle({ message: `Missing base skill at ${baseSkillDir}/SKILL.md` });
    }

    const pkg = yield* Schema.decodeUnknownEffect(packageVersion)(
      yield* fs.readFileString(path.join(root, "package.json")),
    );
    const config = yield* readSkillExperiments(root);

    if (!/^[a-f0-9]{7,}$/i.test(options.commit)) {
      return yield* new InvalidSkillBundle({ message: `Invalid commit SHA: ${options.commit}` });
    }

    const shortSha = options.commit.slice(0, 7);
    const baseUrl = options.baseDownloadUrl.replace(/\/+$/, "");

    yield* fs.makeDirectory(outDir, { recursive: true });
    const staging = yield* fs.makeTempDirectoryScoped({ prefix: "composio-skill-bundles-" });
    const manifestVariants: Record<string, SkillManifestVariant> = {};
    const assets: string[] = [];

    for (const [name, variant] of Object.entries(config.variants)) {
      const variantStage = path.join(staging, name);
      const skillStage = path.join(variantStage, SKILL_DIR_NAME);

      yield* SkillSource.$match(variant.source, {
        Base: () => copyStaticTree(baseSkillDir, skillStage),
        Overlay: ({ path: overlay }) =>
          copyStaticTree(baseSkillDir, skillStage).pipe(Effect.andThen(copyStaticTree(overlay, skillStage))),
        Skill: ({ path: tree }) => copyStaticTree(tree, skillStage),
      });

      const staged = yield* fs.realPath(skillStage);
      const lintErrors = yield* lintSkill(staged);

      // A skill variant is a verbatim snapshot users already have, so the authoring size budget does not apply.
      if (!SkillSource.$is("Skill")(variant.source)) lintErrors.push(...(yield* checkEntrySize(staged)));

      if (lintErrors.length > 0) {
        return yield* new InvalidSkillBundle({
          message: `Variant "${name}" failed skill lint:\n${lintErrors.join("\n")}`,
        });
      }

      const filename = `composio-skill-${name}-${shortSha}.zip`;
      const zipPath = path.join(staging, filename);

      yield* checkedCommand("zip", ["-rq", zipPath, SKILL_DIR_NAME], { cwd: variantStage });
      const bytes = yield* fs.readFile(zipPath);
      const digest = yield* Effect.tryPromise({
        try: () => crypto.subtle.digest("SHA-256", new Uint8Array(bytes)),
        catch: (cause) => new InvalidSkillBundle({ message: `Could not hash ${filename}.`, cause }),
      });
      const sha256 = new Uint8Array(digest).toHex();

      manifestVariants[name] = {
        version: `${pkg.version}+${shortSha}`,
        weight: variant.weight,
        url: `${baseUrl}/${filename}`,
        sha256,
      };
      assets.push(filename);
    }

    const manifest: typeof skillManifest.Type = {
      schemaVersion: 1,
      generatedAt: options.generatedAt ?? new Date(yield* Clock.currentTimeMillis).toISOString(),
      commit: options.commit,
      defaultVariant: config.defaultVariant,
      variants: manifestVariants,
    };

    yield* fs.writeFileString(path.join(staging, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    assets.push("manifest.json");
    const output = yield* fs.makeTempDirectoryScoped({ directory: outDir, prefix: ".skill-bundles-" });

    for (const asset of assets) {
      yield* fs.copyFile(path.join(staging, asset), path.join(output, asset));
    }

    for (const asset of assets) {
      yield* fs.rename(path.join(output, asset), path.join(outDir, asset));
    }

    return manifest;
  }).pipe(Effect.scoped);

const buildCommand = Command.make("build-skill-bundles", buildFlags, (options) =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const manifest = yield* buildSkillBundles({
      root: path.resolve(import.meta.dir, ".."),
      outDir: options.out,
      commit: options.commit,
      baseDownloadUrl: options.baseUrl,
    });

    yield* Console.log(
      `Built ${Object.keys(manifest.variants).length} skill bundle(s) at ${path.resolve(options.out)}`,
    );
  }),
);

if (import.meta.main) {
  const BunRuntime = await import("@effect/platform-bun/BunRuntime");
  const BunServices = await import("@effect/platform-bun/BunServices");

  BunRuntime.runMain(
    Command.run(buildCommand, { version: pkg.version }).pipe(
      Effect.provide(BunServices.layer),
      Effect.catch((error) =>
        (CliError.isCliError(error) ? Effect.void : Console.error(String(error))).pipe(
          Effect.andThen(
            Effect.sync(() => {
              process.exitCode = 2;
            }),
          ),
        ),
      ),
    ),
  );
}
