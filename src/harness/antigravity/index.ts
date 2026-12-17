import { Effect, Schema } from "effect";
import { checkHostedServer, checkPluginManifest } from "../../manifests/native";
import type { Harness, McpConfig } from "../harness";
import { mcpUrls, plugin } from "../plugin";
import { hasCompletedTurn, observeRouting } from "./transcript";

const decodeListing = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({
        name: Schema.String,
        enabled: Schema.Boolean,
        skills: Schema.optionalKey(Schema.Array(Schema.String)),
      }),
    ),
  ),
);

const mcp: McpConfig = { file: "mcp_config.json", url: mcpUrls.default };

export const antigravity: Harness = {
  id: "antigravity",
  binary: "agy",
  configEnv: "HOME",
  environment: { AGY_CLI_DISABLE_AUTO_UPDATE: "true" },
  manifest: ".antigravity-plugin/plugin.json",
  marketplaces: [],
  skills: "skills",
  mcp,
  credentials: ["GEMINI_API_KEY"],
  installCommands: (source) => [["plugin", "install", source]],
  validationArgs: (tree) => ["plugin", "validate", tree, "--strict"],
  headlessArgs: (prompt) => ["-p", prompt, "--output-format", "stream-json", "--print-timeout", "90s"],
  listSkills: ({ run }) =>
    Effect.gen(function* () {
      const detail = yield* run(["plugin", "list", "--json"]);
      const plugins = yield* decodeListing(detail);
      const names = plugins.filter((item) => item.enabled && item.name === plugin).flatMap((item) => item.skills ?? []);

      return { names, detail };
    }),
  isInstalledSkill: (name) => name === plugin,
  checkManifest(tree, pkg) {
    return checkPluginManifest(tree, this, pkg.version, () => this.skills).pipe(
      Effect.andThen(checkHostedServer(tree, this, mcp, (server) => server?.serverUrl)),
    );
  },
  observeRouting,
  hasCompletedTurn,
  docsSources: () => [
    "https://antigravity.google/docs/build-plugins.md",
    "https://antigravity.google/docs/cli/headless.md",
  ],
};
