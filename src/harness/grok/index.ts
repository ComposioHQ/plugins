import { Effect, Schema } from "effect";
import { checkMarketplacePlugin, stringMarketplacePath } from "../../manifests/native";
import type { Harness, McpConfig } from "../harness";
import { mcpUrls, plugin } from "../plugin";
import { hasCompletedTurn, observeRouting } from "./transcript";

const decodeListing = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      skills: Schema.Array(
        Schema.Struct({
          source: Schema.Struct({ type: Schema.String, plugin_name: Schema.optionalKey(Schema.String) }),
          name: Schema.String,
        }),
      ),
    }),
  ),
);

const mcp: McpConfig = { file: ".grok-plugin/servers.json", url: mcpUrls.default };

export const grok: Harness = {
  id: "grok",
  binary: "grok",
  configEnv: "GROK_HOME",
  manifest: ".grok-plugin/plugin.json",
  marketplaces: [".grok-plugin/marketplace.json"],
  skills: "skills",
  rules: [],
  mcp,
  credentials: ["XAI_API_KEY"],
  installCommands: (source) => [["plugin", "install", source, "--trust"]],
  validationArgs: (tree) => ["plugin", "validate", tree],
  headlessArgs: (prompt) => ["-p", prompt, "--output-format", "streaming-messages-json"],
  listSkills: ({ run }) =>
    Effect.gen(function* () {
      const detail = yield* run(["inspect", "--json"]);
      const { skills } = yield* decodeListing(detail);
      const names = skills
        .filter((skill) => skill.source.type === "plugin" && skill.source.plugin_name === plugin)
        .map((skill) => skill.name);

      return { names, detail };
    }),
  isInstalledSkill: (name) => name === plugin,
  checkManifest(tree, pkg) {
    return checkMarketplacePlugin(tree, this, mcp, pkg.version, stringMarketplacePath);
  },
  observeRouting,
  hasCompletedTurn,
  docsSources: () => [
    "https://raw.githubusercontent.com/xai-org/plugin-marketplace/main/README.md",
    "https://raw.githubusercontent.com/xai-org/grok-build/main/crates/codegen/xai-grok-pager/docs/user-guide/09-plugins.md",
    "https://raw.githubusercontent.com/xai-org/grok-build/main/crates/codegen/xai-grok-pager/docs/user-guide/14-headless-mode.md",
  ],
};
