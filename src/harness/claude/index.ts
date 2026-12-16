import { Effect } from "effect";
import { checkMarketplacePlugin, stringMarketplacePath } from "../../manifests/native";
import type { Harness, McpConfig } from "../harness";
import { mcpUrls, plugin, qualified } from "../plugin";
import { hasCompletedTurn, observeRouting } from "./transcript";

const mcp: McpConfig = { file: ".claude-plugin/servers.json", url: mcpUrls.claude };

export const claude: Harness = {
  id: "claude",
  binary: "claude",
  configEnv: "CLAUDE_CONFIG_DIR",
  environment: { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" },
  manifest: ".claude-plugin/plugin.json",
  marketplaces: [".claude-plugin/marketplace.json"],
  skills: "skills",
  rules: [],
  mcp,
  credentials: ["ANTHROPIC_API_KEY"],
  installCommands: (source) => [
    ["plugin", "marketplace", "add", source],
    ["plugin", "install", qualified],
  ],
  validationArgs: (tree) => ["plugin", "validate", tree, "--strict"],
  headlessArgs: (prompt, model) => [
    "-p",
    prompt,
    "--output-format",
    "stream-json",
    "--verbose",
    ...(model === undefined ? [] : ["--model", model]),
    "--allowedTools",
    "Bash",
    "Read",
    "Skill",
  ],
  listSkills: ({ run }) =>
    Effect.gen(function* () {
      const detail = yield* run(["plugin", "details", qualified]);
      const inventory = detail.match(/^[ \t]*Skills \(\d+\)[ \t]*([^\n]*)$/m);

      return { names: inventory ? inventory[1].trim().split(/[,\s]+/) : [], detail };
    }),
  isInstalledSkill: (name) => name === plugin,
  checkManifest(tree, pkg) {
    return checkMarketplacePlugin(tree, this, mcp, pkg.version, stringMarketplacePath);
  },
  observeRouting,
  hasCompletedTurn,
  docsSources: () => [
    "https://code.claude.com/docs/en/plugins-reference.md",
    "https://code.claude.com/docs/en/plugins/cli-reference.md",
    "https://code.claude.com/docs/en/headless.md",
    "https://code.claude.com/docs/en/env-vars.md",
  ],
};
