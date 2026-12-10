import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { harnesses } from "../src/harness/registry";

let fixture: string;
const repo = join(import.meta.dir, "..");
beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), "parity-"));
  for (const path of new Set(["skills", ...harnesses.flatMap(h => [h.manifest, ...h.marketplaces, ...(h.mcp ? [h.mcp] : [])])])) {
    const dest = join(fixture, path);
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(join(repo, path), dest, { recursive: true });
  }
});
afterEach(() => rmSync(fixture, { recursive: true, force: true }));

function check() {
  return Bun.spawnSync([process.execPath, join(repo, "src/manifests/check.ts")], { cwd: fixture });
}
function patch(file: string, changes: Record<string, unknown>) {
  const path = join(fixture, file);
  const data = JSON.parse(readFileSync(path, "utf8"));
  writeFileSync(path, JSON.stringify({ ...data, ...changes }));
}

test("a matching static plugin passes silently", () => {
  const result = check();
  expect(result.exitCode).toBe(0);
  expect(result.stdout.toString() + result.stderr.toString()).toBe("");
});
test.each([
  [".claude-plugin/plugin.json", { version: "0.0.0" }],
  [".grok-plugin/plugin.json", { skills: "./elsewhere" }],
  ["package.json", { pi: { skills: ["./skills/composio"] } }],
  [".claude-plugin/plugin.json", { mcpServers: "./.grok-plugin/servers.json" }],
  [".codex-plugin/servers.json", { mcpServers: { composio: { type: "http", url: "https://example.invalid" } } }],
  [".claude-plugin/servers.json", { mcpServers: { composio: { type: "http", url: "https://connect.composio.dev/mcp" } } }],
  [".codex-plugin/servers.json", { mcpServers: { composio: { type: "http", url: "https://connect.composio.dev/mcp" } } }],
  ["mcp_config.json", { mcpServers: { composio: { serverUrl: "https://connect.composio.dev/mcp/claude" } } }],
  [".agents/plugins/marketplace.json", { plugins: [{ name: "composio", source: { source: "local", path: "./elsewhere" } }] }],
  ["package.json", { dependencies: { runtime: "1" } }],
  ["package.json", { scripts: { prepare: "node setup.js" } }],
  ["package.json", { pi: { skills: ["./skills"], extensions: ["./entry.ts"] } }],
] as const)("reports inconsistent or executable declarations in %s", (path, changes) => {
  patch(path, changes);
  const result = check();
  expect(result.exitCode).toBe(1);
  expect(result.stderr.toString()).toContain(path);
});
test("a missing manifest names the harness and file", () => {
  rmSync(join(fixture, ".antigravity-plugin/plugin.json"));
  expect(check().stderr.toString()).toMatch(/antigravity.*\.antigravity-plugin\/plugin.json/i);
});
test("rejects hooks nested in a skill", () => {
  writeFileSync(join(fixture, "skills/composio/hooks.json"), "{}");
  expect(check().stderr.toString()).toContain("skills/composio/hooks.json");
});
