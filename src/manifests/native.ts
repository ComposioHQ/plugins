import { Effect, Schema } from "effect";
import { marketplace, plugin, type Harness } from "../harness/registry";
import { manifestFields, type ManifestTree } from "./tree";

const NativeManifest = Schema.fromJsonString(Schema.Struct({
  ...manifestFields,
  skills: Schema.optionalKey(Schema.String),
  mcpServers: Schema.optionalKey(Schema.String),
}));

const McpServer = Schema.Struct({
  serverUrl: Schema.optionalKey(Schema.String),
  type: Schema.optionalKey(Schema.String),
  url: Schema.optionalKey(Schema.String),
  command: Schema.optionalKey(Schema.Unknown),
});

const decodeServers = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Struct({
  mcpServers: Schema.optionalKey(Schema.Record(Schema.String, McpServer)),
})));

const MarketplaceSource = Schema.Union([
  Schema.String,
  Schema.Struct({ source: Schema.Literal("local"), path: Schema.String }),
]);

const decodeMarketplace = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  plugins: Schema.optionalKey(Schema.Array(Schema.Struct({
    name: Schema.optionalKey(Schema.String),
    version: Schema.optionalKey(Schema.String),
    source: Schema.optionalKey(MarketplaceSource),
  }))),
})));

type NativeManifest = typeof NativeManifest.Type;
type McpServer = typeof McpServer.Type;
type MarketplacePath = (source: typeof MarketplaceSource.Type | undefined) => string | undefined;

const decodeNativeManifest = Schema.decodeUnknownEffect(NativeManifest);

export const localMarketplacePath: MarketplacePath = (source) =>
  typeof source === "object" ? source.path : undefined;

export const stringMarketplacePath: MarketplacePath = (source) =>
  typeof source === "string" ? source : undefined;

const checkPluginManifest = (
  tree: ManifestTree,
  host: Harness,
  version: string | undefined,
  skillPath: (manifest: NativeManifest | undefined) => string | undefined,
) => Effect.gen(function* () {
  const manifest = yield* tree.read(host.manifest, host.id, decodeNativeManifest);
  const location = `${host.id} ${host.manifest}`;
  if (manifest?.name !== plugin) tree.report(location, `expected plugin name ${plugin}`);
  if (manifest?.version !== version) tree.report(location, `expected version ${version}`);
  if (!(yield* tree.hasSharedSkills([skillPath(manifest)], host.skills))) {
    tree.report(location, "expected exactly the shared skills/ directory");
  }
  if (manifest?.hooks !== undefined) tree.report(location, "remove executable hooks or extensions");
  return manifest;
});

const checkHostedServer = (
  tree: ManifestTree,
  host: Harness,
  serverUrl: (server: McpServer | undefined) => string | undefined,
) => Effect.gen(function* () {
  const { id, mcp, mcpUrl } = host;
  if (!mcp) return;
  const config = yield* tree.read(mcp, id, decodeServers);
  const servers = config?.mcpServers;
  const server = servers?.[plugin];
  if (serverUrl(server) !== mcpUrl || Object.keys(servers ?? {}).length !== 1 || server?.command !== undefined) {
    tree.report(`${id} ${mcp}`, `expected the hosted ${plugin} MCP server at ${mcpUrl}`);
  }
});

export const checkAntigravityManifest = (tree: ManifestTree, host: Harness, version: string | undefined) =>
  Effect.gen(function* () {
    yield* checkPluginManifest(tree, host, version, () => host.skills);
    yield* checkHostedServer(tree, host, (server) => server?.serverUrl);
  });

export const checkMarketplacePlugin = (
  tree: ManifestTree,
  host: Harness,
  version: string | undefined,
  marketplacePath: MarketplacePath,
) => Effect.gen(function* () {
  const manifest = yield* checkPluginManifest(tree, host, version, (data) => data?.skills);
  if (host.mcp && !(yield* tree.pointsTo(manifest?.mcpServers, host.mcp))) {
    tree.report(`${host.id} ${host.manifest}`, `expected mcpServers to reference ${host.mcp}`);
  }
  yield* checkHostedServer(tree, host, (server) => server?.type === "http" ? server.url : undefined);

  for (const file of host.marketplaces) {
    const catalog = yield* tree.read(file, host.id, decodeMarketplace);
    const item = catalog?.plugins?.[0];
    if (catalog?.name !== marketplace || catalog.plugins?.length !== 1 ||
        item?.name !== plugin || !(yield* tree.pointsTo(marketplacePath(item.source), ".")) ||
        (item.version !== undefined && item.version !== version)) {
      tree.report(`${host.id} ${file}`, `expected ${plugin}@${marketplace} to install the release root`);
    }
  }
});
