import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let root: string;
const entry = "---\nname: demo\ndescription: Find example records.\n---\n";
function run(command: string, ...args: string[]) {
  return Bun.spawnSync([process.execPath, join(import.meta.dir, "../src/authoring", command + ".ts"), ...args], { cwd: root });
}
function lint(content: string) {
  writeFileSync(join(root, "skills/demo/SKILL.md"), content);
  return run("lint");
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "skill-authoring-"));
  mkdirSync(join(root, "skills/demo"), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("scaffolds a usable skill and preserves an existing one", () => {
  expect(run("new-skill", "sample").exitCode).toBe(0);
  writeFileSync(join(root, "skills/demo/SKILL.md"), entry);
  expect(run("lint").exitCode).toBe(0);
  expect(run("new-skill", "demo").exitCode).toBe(1);
  expect(readFileSync(join(root, "skills/demo/SKILL.md"), "utf8")).toBe(entry);
});
test("rejects names that escape the skills directory", () => {
  expect(run("new-skill", "../another").exitCode).toBe(1);
});
test("names unexpected frontmatter fields", () => {
  const result = lint(entry.replace("description:", "model: auto\ndescription:"));
  expect(result.exitCode).toBe(1);
  expect(result.stderr.toString()).toContain("model");
});
test("reports the UTF-8 size of an oversized entry", () => {
  const content = entry + "é".repeat(4_100);
  const result = lint(content);
  expect(result.exitCode).toBe(1);
  expect(result.stderr.toString()).toContain(String(Buffer.byteLength(content)));
});
test("reports references outside the skill, including reference-style links", () => {
  const result = lint(entry + "See [usage][guide].\n\n[guide]: ../shared.md\n");
  expect(result.exitCode).toBe(1);
  expect(result.stderr.toString()).toContain("../shared.md");
});
test("reports harness-specific variables in bundled guidance", () => {
  writeFileSync(join(root, "skills/demo/usage.md"), "Read files from CLAUDE_PLUGIN_ROOT.");
  const result = lint(entry + "See [usage](usage.md).");
  expect(result.exitCode).toBe(1);
  expect(result.stderr.toString()).toContain("CLAUDE_PLUGIN_ROOT");
});
