import { Clock, Console, Data, Effect, FileSystem, Path, Schema } from "effect";
import { CliError, Command, Flag } from "effect/cli";
import pkg from "../package.json";
import { checkEntrySize, lintSkill } from "../src/authoring/lint";
import { BUCKETS, Experiment, VariantName } from "../src/experiments/assign";
import { MANIFEST_V1, MANIFEST_V2, type ManifestV1, type ManifestV2 } from "../src/experiments/manifest";
import { checkedCommand } from "./lib/command";
import { copyStaticTree } from "./lib/static-tree";

const buildFlags = {
  out: Flag.String("out").pipe(
    Flag.withDescription("Output directory for bundles, manifest.json, and manifest.v2.json"),
  ),
  commit: Flag.String("commit").pipe(Flag.withDescription("Git commit SHA to stamp into the manifest")),
  baseUrl: Flag.String("base-url").pipe(Flag.withDescription("Base download URL for published bundles")),
};

class InvalidSkillBundle extends Schema.TaggedError<InvalidSkillBundle>()("InvalidSkillBundle", {
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

const experimentsConfig = Schema.fromJsonString(
  Schema.Struct({
    stable: VariantName,
    variants: Schema.Record(
      VariantName,
      Schema.Struct({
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
    experiment: Schema.NullOr(Experiment),
  }).check(
    Schema.makeFilter(
      (config) =>
        Object.hasOwn(config.variants, config.stable) || `stable "${config.stable}" is not defined in variants.`,
    ),
    Schema.makeFilter((config) =>
      (config.experiment?.arms ?? []).flatMap((arm) =>
        Object.hasOwn(config.variants, arm.variant)
          ? []
          : [`Experiment arm "${arm.variant}" is not defined in variants.`],
      ),
    ),
  ),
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
// Fixed metadata keeps a bundle's bytes, and so its sha256, a function of its files alone.
const ZIP_ENTRY_TIME = new Date("2000-01-01T00:00:00Z");

export const readSkillExperiments = (root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const configPath = path.join(root, "experiments", "skills.json");
    const contents = yield* fs.readFileString(configPath);
    const config = yield* Schema.decodeUnknownEffect(experimentsConfig)(contents).pipe(
      Effect.mapError((cause) => new InvalidSkillBundle({ message: `${configPath}: ${cause.message}`, cause })),
    );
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

    const variants: Record<string, SkillSource> = {};

    for (const [name, variant] of Object.entries(config.variants)) {
      variants[name] = yield* decodeSource(name, variant);
    }

    return { stable: config.stable, variants, experiment: config.experiment };
  });

const zipReproducibly = (variantStage: string, zipPath: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const entries = (yield* fs.readDirectory(path.join(variantStage, SKILL_DIR_NAME), { recursive: true }))
      .map((entry) => path.join(SKILL_DIR_NAME, entry))
      .concat(SKILL_DIR_NAME)
      .sort();

    for (const entry of entries) {
      const file = path.join(variantStage, entry);

      yield* fs.chmod(file, (yield* fs.stat(file)).type === "Directory" ? 0o755 : 0o644);
      yield* fs.utimes(file, ZIP_ENTRY_TIME, ZIP_ENTRY_TIME);
    }

    yield* checkedCommand("zip", ["-q", "-X", zipPath, ...entries], { cwd: variantStage, env: { TZ: "UTC" } });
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
    const bundles: Record<string, { readonly sha256: string; readonly url: string }> = {};
    const assets: string[] = [];

    for (const [name, source] of Object.entries(config.variants)) {
      const variantStage = path.join(staging, name);
      const skillStage = path.join(variantStage, SKILL_DIR_NAME);

      yield* SkillSource.$match(source, {
        Base: () => copyStaticTree(baseSkillDir, skillStage),
        Overlay: ({ path: overlay }) =>
          copyStaticTree(baseSkillDir, skillStage).pipe(Effect.andThen(copyStaticTree(overlay, skillStage))),
        Skill: ({ path: tree }) => copyStaticTree(tree, skillStage),
      });

      const staged = yield* fs.realPath(skillStage);
      const lintErrors = yield* lintSkill(staged);

      // A skill variant is a verbatim snapshot users already have, so the authoring size budget does not apply.
      if (!SkillSource.$is("Skill")(source)) lintErrors.push(...(yield* checkEntrySize(staged)));

      if (lintErrors.length > 0) {
        return yield* new InvalidSkillBundle({
          message: `Variant "${name}" failed skill lint:\n${lintErrors.join("\n")}`,
        });
      }

      const filename = `composio-skill-${name}-${shortSha}.zip`;
      const zipPath = path.join(staging, filename);

      yield* zipReproducibly(variantStage, zipPath);
      const bytes = yield* fs.readFile(zipPath);
      const digest = yield* Effect.tryPromise({
        try: () => crypto.subtle.digest("SHA-256", new Uint8Array(bytes)),
        catch: (cause) => new InvalidSkillBundle({ message: `Could not hash ${filename}.`, cause }),
      });

      bundles[name] = { sha256: new Uint8Array(digest).toHex(), url: `${baseUrl}/${filename}` };
      assets.push(filename);
    }

    const stable = bundles[config.stable];
    const v1: ManifestV1 = {
      schemaVersion: 1,
      generatedAt: options.generatedAt ?? new Date(yield* Clock.currentTimeMillis).toISOString(),
      commit: options.commit,
      defaultVariant: config.stable,
      variants: Object.fromEntries(
        Object.entries(bundles).map(([name, bundle]) => [
          name,
          { version: `${pkg.version}+${shortSha}`, weight: name === config.stable ? 100 : 0, ...bundle },
        ]),
      ),
    };
    const v2: ManifestV2 = {
      schemaVersion: 2,
      commit: options.commit,
      stable: { variant: config.stable, ...stable },
      bundles: Object.fromEntries((config.experiment?.arms ?? []).map((arm) => [arm.variant, bundles[arm.variant]])),
      experiment:
        config.experiment === null
          ? null
          : {
              id: config.experiment.id,
              coverage: config.experiment.coverage,
              buckets: BUCKETS,
              arms: config.experiment.arms,
            },
    };

    yield* fs.writeFileString(path.join(staging, MANIFEST_V1), JSON.stringify(v1, null, 2) + "\n");
    yield* fs.writeFileString(path.join(staging, MANIFEST_V2), JSON.stringify(v2, null, 2) + "\n");
    assets.push(MANIFEST_V1, MANIFEST_V2);
    const output = yield* fs.makeTempDirectoryScoped({ directory: outDir, prefix: ".skill-bundles-" });

    for (const asset of assets) {
      yield* fs.copyFile(path.join(staging, asset), path.join(output, asset));
    }

    for (const asset of assets) {
      yield* fs.rename(path.join(output, asset), path.join(outDir, asset));
    }

    return { v1, v2 };
  }).pipe(Effect.scoped);

const buildCommand = Command.make("build-skill-bundles", buildFlags, (options) =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const { v2 } = yield* buildSkillBundles({
      root: path.resolve(import.meta.dir, ".."),
      outDir: options.out,
      commit: options.commit,
      baseDownloadUrl: options.baseUrl,
    });

    yield* Console.log(
      `Built skill bundles at ${path.resolve(options.out)} (stable ${v2.stable.variant}, experiment ${v2.experiment?.id ?? "none"})`,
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
