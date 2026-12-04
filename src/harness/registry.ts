export const plugin = "composio";
export const marketplace = "composio-plugins";
export const repository = "ComposioHQ/plugins";
export const mcpUrl = "https://connect.composio.dev/mcp";
export const qualified = `${plugin}@${marketplace}`;

export interface Harness {
  id: "claude" | "codex" | "pi" | "antigravity" | "grok";
  binary: string;
  configEnv: string;
  manifest: string;
  marketplaces: string[];
  skills: string;
  mcp: string | null;
  credential: string;
  validate?(tree: string): string[];
  install(source: string): string[][];
  list: string[];
  headless(prompt: string): string[];
}

export const harnesses: Harness[] = [
  {
    id: "claude", binary: "claude", configEnv: "CLAUDE_CONFIG_DIR",
    manifest: ".claude-plugin/plugin.json", marketplaces: [".claude-plugin/marketplace.json"],
    skills: "skills", mcp: ".claude-plugin/servers.json", credential: "ANTHROPIC_API_KEY",
    install: source => [["plugin", "marketplace", "add", source], ["plugin", "install", qualified]],
    list: ["plugin", "details", qualified],
    validate: tree => ["plugin", "validate", tree, "--strict"],
    headless: prompt => ["-p", prompt, "--output-format", "stream-json", "--verbose", "--allowedTools", "Bash(composio:*)", "Skill"],
  },
  {
    id: "codex", binary: "codex", configEnv: "CODEX_HOME",
    manifest: ".codex-plugin/plugin.json", marketplaces: [".agents/plugins/marketplace.json"],
    skills: "skills", mcp: ".codex-plugin/servers.json", credential: "CODEX_API_KEY",
    install: source => [["plugin", "marketplace", "add", source], ["plugin", "add", qualified]],
    list: ["app-server", "--stdio"],
    headless: prompt => ["exec", "--json", "--sandbox", "workspace-write", "--skip-git-repo-check", "-c", "allow_login_shell=false", prompt],
  },
  {
    id: "pi", binary: "pi", configEnv: "PI_CODING_AGENT_DIR",
    manifest: "package.json", marketplaces: [], skills: "skills", mcp: null, credential: "ANTHROPIC_API_KEY",
    install: source => [["install", source]], list: ["--mode", "rpc", "--no-session"],
    headless: prompt => ["-p", "--mode", "json", "--no-session", "--model", "anthropic/claude-sonnet-4-6", prompt],
  },
  {
    id: "antigravity", binary: "agy", configEnv: "HOME",
    manifest: ".antigravity-plugin/plugin.json", marketplaces: [], skills: "skills", mcp: "mcp_config.json",
    credential: "GEMINI_API_KEY", install: source => [["plugin", "install", source]], list: ["plugin", "list", "--json"],
    validate: tree => ["plugin", "validate", tree, "--strict"],
    headless: prompt => ["-p", prompt, "--output-format", "stream-json", "--print-timeout", "90s"],
  },
  {
    id: "grok", binary: "grok", configEnv: "GROK_HOME",
    manifest: ".grok-plugin/plugin.json", marketplaces: [".grok-plugin/marketplace.json"],
    skills: "skills", mcp: ".grok-plugin/servers.json", credential: "XAI_API_KEY",
    install: source => [["plugin", "install", source, "--trust"]], list: ["inspect", "--json"],
    validate: tree => ["plugin", "validate", tree],
    headless: prompt => ["-p", prompt, "--output-format", "streaming-messages-json"],
  },
];
