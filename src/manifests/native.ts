import { Effect, Option, Schema } from "effect";
import type { HarnessManifest, McpConfig } from "../harness/harness";
import { marketplace, plugin } from "../harness/plugin";
import { manifestFields, type ManifestTree } from "./tree";

const NativeManifest = Schema.fromJsonString(
  Schema.Struct({
    ...manifestFields,
    skills: Schema.optionalKey(Schema.String),
    mcpServers: Schema.optionalKey(Schema.String),
  }),
);

const McpServer = Schema.Struct({
  serverUrl: Schema.optionalKey(Schema.String),
  type: Schema.optionalKey(Schema.String),
  url: Schema.optionalKey(Schema.String),
  command: Schema.optionalKey(Schema.Unknown),
});

const decodeServers = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      mcpServers: Schema.optionalKey(Schema.Record(Schema.String, McpServer)),
    }),
  ),
);

const MarketplaceSource = Schema.Union([
  Schema.String,
  Schema.Struct({ source: Schema.Literal("local"), path: Schema.String }),
]);

const decodeMarketplace = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      name: Schema.optionalKey(Schema.String),
      plugins: Schema.optionalKey(
        Schema.Array(
          Schema.Struct({
            name: Schema.optionalKey(Schema.String),
            version: Schema.optionalKey(Schema.String),
            source: Schema.optionalKey(MarketplaceSource),
          }),
        ),
      ),
    }),
  ),
);

type NativeManifest = typeof NativeManifest.Type;
type McpServer = typeof McpServer.Type;
type MarketplacePath = (source: typeof MarketplaceSource.Type | undefined) => string | undefined;

const decodeNativeManifest = Schema.decodeUnknownEffect(NativeManifest);

export const localMarketplacePath: MarketplacePath = (source) => (typeof source === "object" ? source.path : undefined);

export const stringMarketplacePath: MarketplacePath = (source) => (typeof source === "string" ? source : undefined);

export const checkPluginManifest = (
  tree: ManifestTree,
  host: HarnessManifest,
  version: string,
  skillPath: (manifest: NativeManifest) => string | undefined,
) =>
  Effect.gen(function* () {
    const read = yield* tree.read(host.manifest, host.id, decodeNativeManifest);

    if (Option.isNone(read)) return read;

    const manifest = read.value;
    const location = `${host.id} ${host.manifest}`;

    if (manifest.name !== plugin) tree.report(location, `expected plugin name ${plugin}`);

    if (manifest.version !== version) tree.report(location, `expected version ${version}`);

    if (!(yield* tree.hasSharedSkills([skillPath(manifest)], host.skills))) {
      tree.report(location, "expected exactly the shared skills/ directory");
    }

    if (manifest.hooks !== undefined) tree.report(location, "remove executable hooks or extensions");

    return read;
  });

export const checkHostedServer = (
  tree: ManifestTree,
  host: HarnessManifest,
  mcp: McpConfig,
  serverUrl: (server: McpServer | undefined) => string | undefined,
) =>
  Effect.gen(function* () {
    const { id } = host;
    const config = yield* tree.read(mcp.file, id, decodeServers);

    if (Option.isNone(config)) return;

    const servers = config.value.mcpServers ?? {};
    const server: McpServer | undefined = servers[plugin];

    if (serverUrl(server) !== mcp.url || Object.keys(servers).length !== 1 || server?.command !== undefined) {
      tree.report(`${id} ${mcp.file}`, `expected the hosted ${plugin} MCP server at ${mcp.url}`);
    }
  });

export const checkMarketplacePlugin = (
  tree: ManifestTree,
  host: HarnessManifest,
  mcp: McpConfig,
  version: string,
  marketplacePath: MarketplacePath,
) =>
  Effect.gen(function* () {
    const manifest = yield* checkPluginManifest(tree, host, version, (data) => data.skills);

    if (Option.isSome(manifest) && !(yield* tree.pointsTo(manifest.value.mcpServers, mcp.file))) {
      tree.report(`${host.id} ${host.manifest}`, `expected mcpServers to reference ${mcp.file}`);
    }

    yield* checkHostedServer(tree, host, mcp, (server) => (server?.type === "http" ? server.url : undefined));

    for (const file of host.marketplaces) {
      const read = yield* tree.read(file, host.id, decodeMarketplace);

      if (Option.isNone(read)) continue;

      const catalog = read.value;
      const item = catalog.plugins?.[0];

      if (
        catalog.name !== marketplace ||
        catalog.plugins?.length !== 1 ||
        item?.name !== plugin ||
        !(yield* tree.pointsTo(marketplacePath(item.source), ".")) ||
        (item.version !== undefined && item.version !== version)
      ) {
        tree.report(`${host.id} ${file}`, `expected ${plugin}@${marketplace} to install the release root`);
      }
    }
  });
