import { expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { harnesses, mcpUrl } from "../src/harness/registry";

test("five installable harnesses share the skill tree and expose their MCP capability", () => {
  expect(harnesses.map(h => h.id).sort()).toEqual(["antigravity", "claude", "codex", "grok", "pi"]);
  for (const host of harnesses) {
    for (const file of [host.manifest, ...host.marketplaces]) {
      expect(JSON.parse(readFileSync(file, "utf8"))).toBeObject();
    }
    expect(realpathSync(host.skills)).toEqual(realpathSync("skills"));
    if (host.id === "pi") expect(host.mcp).toBeNull();
    else expect(readFileSync(host.mcp!, "utf8")).toContain(mcpUrl);
  }
});
