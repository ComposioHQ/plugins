import { Effect, Option, Schema } from "effect";
import { manifestFields, type ManifestTree } from "./tree";

export const stableVersion = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;

const runtimeDependencies = [
  "dependencies",
  "optionalDependencies",
  "peerDependencies",
  "bundledDependencies",
  "bundleDependencies",
] as const;

const PackageManifest = Schema.fromJsonString(
  Schema.Struct({
    ...manifestFields,
    version: Schema.String.check(Schema.isPattern(stableVersion, { message: "expected an x.y.z version" })),
    dependencies: Schema.optionalKey(Schema.Unknown),
    optionalDependencies: Schema.optionalKey(Schema.Unknown),
    peerDependencies: Schema.optionalKey(Schema.Unknown),
    bundledDependencies: Schema.optionalKey(Schema.Unknown),
    bundleDependencies: Schema.optionalKey(Schema.Unknown),
    scripts: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
    pi: Schema.optionalKey(
      Schema.Struct({
        skills: Schema.optionalKey(Schema.Array(Schema.String)),
        extensions: Schema.optionalKey(Schema.Unknown),
      }),
    ),
  }),
);

export type PackageManifest = typeof PackageManifest.Type;

const file = "package.json";
const lifecycleScript =
  /^(?:pre|post)?(?:install|prepare|pack|publish)$|^prepublishOnly$|^predependencies$|^dependencies$|^postdependencies$/;

export const checkPackageManifest = (tree: ManifestTree) =>
  Effect.gen(function* () {
    const read = yield* tree.read(file, "pi", Schema.decodeUnknownEffect(PackageManifest));

    if (Option.isNone(read)) return read;

    const pkg = read.value;

    if (!pkg.name?.trim()) tree.report(file, "missing npm package name");

    for (const key of runtimeDependencies) {
      if (Object.keys(pkg[key] ?? {}).length) tree.report(file, `remove runtime ${key}`);
    }

    for (const key of Object.keys(pkg.scripts ?? {})) {
      if (lifecycleScript.test(key)) tree.report(file, `remove the ${key} lifecycle script`);
    }

    return read;
  });
