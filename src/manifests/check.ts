import { Console, Effect, FileSystem, Path, PlatformError, Result, Schema, Stdio } from "effect";
import { harnesses, marketplace, plugin } from "../harness/registry";

export const stableVersion = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;

class ManifestCheckError extends Schema.TaggedError<ManifestCheckError>()("ManifestCheckError", {
  diagnostics: Schema.Array(Schema.String),
}) {
  override get message() {
    return this.diagnostics.join("\n");
  }
}

const runtimeDependencies = [
  "dependencies",
  "optionalDependencies",
  "peerDependencies",
  "bundledDependencies",
  "bundleDependencies",
] as const;
const manifestFields = {
  name: Schema.optionalKey(Schema.String),
  version: Schema.optionalKey(Schema.String),
  hooks: Schema.optionalKey(Schema.Unknown),
};
const decodeManifest = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Struct({
  ...manifestFields,
  skills: Schema.optionalKey(Schema.String),
  mcpServers: Schema.optionalKey(Schema.String),
})));
const decodePackage = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Struct({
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
})));
const decodeServers = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Struct({
  mcpServers: Schema.optionalKey(Schema.Record(Schema.String, Schema.Struct({
    serverUrl: Schema.optionalKey(Schema.String),
    type: Schema.optionalKey(Schema.String),
    url: Schema.optionalKey(Schema.String),
    command: Schema.optionalKey(Schema.Unknown),
  }))),
})));
const decodeMarketplace = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  plugins: Schema.optionalKey(Schema.Array(Schema.Struct({
    name: Schema.optionalKey(Schema.String),
    version: Schema.optionalKey(Schema.String),
    source: Schema.optionalKey(Schema.Union([
      Schema.String,
      Schema.Struct({ source: Schema.Literal("local"), path: Schema.String }),
    ])),
  }))),
})));

export const checkManifests = (directory: string) => Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.realPath(directory);
  const errors: string[] = [];

  const read = <A>(file: string, host: string, decode: (text: string) => Effect.Effect<A, Schema.SchemaError>) =>
    Effect.gen(function* () {
      const result = yield* Effect.result(fs.readFileString(path.join(root, file)).pipe(Effect.flatMap(decode)));
      if (Result.isSuccess(result)) return result.success;
      errors.push(`${host} ${file}: ${result.failure.message}`);
    });

  const pointsTo = (reference: string | undefined, expected: string) => Effect.gen(function* () {
    if (!reference || (!reference.startsWith("./") && reference !== expected)) return false;
    const target = path.resolve(root, reference);
    const canonical = path.resolve(root, expected);
    return target === canonical && (yield* fs.exists(target)) && (yield* fs.realPath(target)) === canonical;
  });

  const pkg = yield* read("package.json", "pi", decodePackage);
  if (!pkg?.version || !stableVersion.test(pkg.version)) errors.push("package.json: expected an x.y.z version");
  if (!pkg?.name?.trim()) errors.push("package.json: missing npm package name");
  for (const key of runtimeDependencies) {
    if (Object.keys(pkg?.[key] ?? {}).length) errors.push(`package.json: remove runtime ${key}`);
  }
  for (const key of Object.keys(pkg?.scripts ?? {})) {
    if (/^(?:pre|post)?(?:install|prepare|pack|publish)$|^prepublishOnly$|^predependencies$|^dependencies$|^postdependencies$/.test(key)) {
      errors.push(`package.json: remove the ${key} lifecycle script`);
    }
  }

  const skills = path.join(root, "skills");
  if (!(yield* fs.exists(path.join(skills, plugin, "SKILL.md")))) errors.push(`skills/${plugin}/SKILL.md: routing skill is missing`);
  if ((yield* fs.exists(skills)) && (yield* fs.stat(skills)).type === "Directory") {
    for (const entry of yield* fs.readDirectoryEntries(skills)) {
      if (entry.type !== "Directory" || !(yield* fs.exists(path.join(skills, entry.name, "SKILL.md")))) {
        errors.push(`skills/${entry.name}: expected a skill directory containing SKILL.md`);
      }
    }
  }

  for (const host of harnesses) {
    const { id, manifest, mcp, mcpUrl } = host;
    const data = id === "pi" ? undefined : yield* read(manifest, id, decodeManifest);
    const report = (message: string) => errors.push(`${id} ${manifest}: ${message}`);
    if (id !== "pi" && data?.name !== plugin) report(`expected plugin name ${plugin}`);
    if (id !== "pi" && data?.version !== pkg?.version) report(`expected version ${pkg?.version}`);

    const declared = id === "pi" ? pkg?.pi?.skills : [id === "antigravity" ? host.skills : data?.skills];
    if (declared?.length !== 1 || !(yield* pointsTo(declared[0], "skills")) || !(yield* pointsTo(host.skills, "skills"))) {
      report("expected exactly the shared skills/ directory");
    }
    if ((id === "pi" ? pkg?.hooks : data?.hooks) !== undefined || (id === "pi" && pkg?.pi?.extensions !== undefined)) {
      report("remove executable hooks or extensions");
    }

    if (mcp) {
      if (id !== "antigravity" && !(yield* pointsTo(data?.mcpServers, mcp))) report(`expected mcpServers to reference ${mcp}`);
      const config = yield* read(mcp, id, decodeServers);
      const servers = config?.mcpServers;
      const server = servers?.[plugin];
      const correct = id === "antigravity" ? server?.serverUrl === mcpUrl : server?.type === "http" && server?.url === mcpUrl;
      if (!correct || Object.keys(servers ?? {}).length !== 1 || server?.command !== undefined) {
        errors.push(`${id} ${mcp}: expected the hosted ${plugin} MCP server at ${mcpUrl}`);
      }
    }

    for (const file of host.marketplaces) {
      const catalog = yield* read(file, id, decodeMarketplace);
      const item = catalog?.plugins?.[0];
      const source = id === "codex"
        ? typeof item?.source === "object" ? item.source.path : undefined
        : typeof item?.source === "string" ? item.source : undefined;
      if (catalog?.name !== marketplace || catalog.plugins?.length !== 1 ||
          item?.name !== plugin || !(yield* pointsTo(source, ".")) ||
          (item.version !== undefined && item.version !== pkg?.version)) {
        errors.push(`${id} ${file}: expected ${plugin}@${marketplace} to install the release root`);
      }
    }
  }

  const checkHooks = (directory: string): Effect.Effect<void, PlatformError.PlatformError> => Effect.gen(function* () {
    for (const entry of yield* fs.readDirectoryEntries(path.join(root, directory))) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const file = path.join(directory, entry.name);
      if (entry.name === "hooks.json" || (entry.name === "hooks" && entry.type === "Directory")) {
        errors.push(`${file}: remove plugin hooks`);
      } else if (entry.type === "Directory") {
        yield* checkHooks(file);
      }
    }
  });

  if (yield* fs.exists(path.join(root, "plugin.json"))) errors.push("plugin.json: use each harness's own manifest");
  yield* checkHooks("");
  if (errors.length) return yield* new ManifestCheckError({ diagnostics: errors });
});

if (import.meta.main) {
  const BunRuntime = await import("@effect/platform-bun/BunRuntime");
  const BunServices = await import("@effect/platform-bun/BunServices");
  const main = Effect.gen(function* () {
    const stdio = yield* Stdio.Stdio;
    const [root = "."] = yield* stdio.args;
    yield* checkManifests(root);
  });
  BunRuntime.runMain(main.pipe(
    Effect.tapError((error) => Console.error(error.message)),
    Effect.provide(BunServices.layer),
  ), { disableErrorReporting: true });
}
