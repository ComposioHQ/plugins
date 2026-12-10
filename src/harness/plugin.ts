export const plugin = "composio";
export const marketplace = "composio-plugins";
// The Claude and Codex endpoints apply Anthropic's and OpenAI's directory policies.
export const mcpUrls = {
  default: "https://connect.composio.dev/mcp",
  claude: "https://connect.composio.dev/mcp/claude",
  openai: "https://connect.composio.dev/mcp/openai",
} as const;
export const qualified = `${plugin}@${marketplace}`;
