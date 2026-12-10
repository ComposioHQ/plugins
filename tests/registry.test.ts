import { expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { harnesses, mcpUrls } from "../src/harness/registry";

test("Claude and Codex use their marketplace MCP endpoints and the rest use the general one", () => {
  const urls = Object.fromEntries(harnesses.map(h => [h.id, h.mcpUrl]));
  expect(urls).toEqual({
    claude: mcpUrls.claude, codex: mcpUrls.openai, antigravity: mcpUrls.default, grok: mcpUrls.default, pi: null,
  });
});

test("five installable harnesses share the skill tree and expose their MCP capability", () => {
  expect(harnesses.map(h => h.id).sort()).toEqual(["antigravity", "claude", "codex", "grok", "pi"]);
  for (const host of harnesses) {
    for (const file of [host.manifest, ...host.marketplaces]) {
      expect(JSON.parse(readFileSync(file, "utf8"))).toBeObject();
    }
    expect(realpathSync(host.skills)).toEqual(realpathSync("skills"));
    if (host.id === "pi") expect(host.mcp).toBeNull();
    else {
      const server = JSON.parse(readFileSync(host.mcp!, "utf8")).mcpServers.composio;
      expect(server.url ?? server.serverUrl).toBe(host.mcpUrl!);
    }
  }
});
