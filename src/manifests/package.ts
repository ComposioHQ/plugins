import { Effect, Schema } from "effect";
import type { Harness } from "../harness/registry";
import { manifestFields, type ManifestTree } from "./tree";

export const stableVersion = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;

const runtimeDependencies = [
  "dependencies",
  "optionalDependencies",
  "peerDependencies",
  "bundledDependencies",
  "bundleDependencies",
] as const;

const PackageManifest = Schema.fromJsonString(Schema.Struct({
  ...manifestFields,
  dependencies: Schema.optionalKey(Schema.Unknown),
  optionalDependencies: Schema.optionalKey(Schema.Unknown),
  peerDependencies: Schema.optionalKey(Schema.Unknown),
  bundledDependencies: Schema.optionalKey(Schema.Unknown),
  bundleDependencies: Schema.optionalKey(Schema.Unknown),
  scripts: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  pi: Schema.optionalKey(Schema.Struct({
    skills: Schema.optionalKey(Schema.Array(Schema.String)),
    extensions: Schema.optionalKey(Schema.Unknown),
  })),
}));

const file = "package.json";
const lifecycleScript = /^(?:pre|post)?(?:install|prepare|pack|publish)$|^prepublishOnly$|^predependencies$|^dependencies$|^postdependencies$/;

export const checkPackageManifest = (tree: ManifestTree) => Effect.gen(function* () {
  const pkg = yield* tree.read(file, "pi", Schema.decodeUnknownEffect(PackageManifest));
  if (!pkg?.version || !stableVersion.test(pkg.version)) tree.report(file, "expected an x.y.z version");
  if (!pkg?.name?.trim()) tree.report(file, "missing npm package name");
  for (const key of runtimeDependencies) {
    if (Object.keys(pkg?.[key] ?? {}).length) tree.report(file, `remove runtime ${key}`);
  }
  for (const key of Object.keys(pkg?.scripts ?? {})) {
    if (lifecycleScript.test(key)) tree.report(file, `remove the ${key} lifecycle script`);
  }
  return pkg;
});

export const checkPiManifest = (tree: ManifestTree, host: Harness, pkg: typeof PackageManifest.Type | undefined) =>
  Effect.gen(function* () {
    const location = `pi ${host.manifest}`;
    if (!(yield* tree.hasSharedSkills(pkg?.pi?.skills, host.skills))) {
      tree.report(location, "expected exactly the shared skills/ directory");
    }
    if (pkg?.hooks !== undefined || pkg?.pi?.extensions !== undefined) {
      tree.report(location, "remove executable hooks or extensions");
    }
  });
