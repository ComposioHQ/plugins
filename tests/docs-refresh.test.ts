import { expect, test } from "bun:test";
import { checkDigest, modelAvailable } from "../scripts/docs-refresh";

const source = "https://example.org/cli.md";
const headings = [
  "Manifest",
  "Skills",
  "MCP",
  "Hooks",
  "Install and list",
  "Configuration",
  "Headless mode",
  "Naming",
  "Verified on binary",
];
const digest = [
  "# Demo",
  "",
  "Version 1.0.0 · 2026-12-04",
  ...headings.flatMap((h) => ["", "## " + h, "", "- Example. [Source](" + source + ")"]),
].join("\n");

test("each claim needs its own citation", () => {
  expect(() => checkDigest(digest, "1.0.0", [source])).not.toThrow();
  expect(() => checkDigest(digest + "\n- Another claim.", "1.0.0", [source])).toThrow(/source/i);
  expect(() =>
    checkDigest(digest.replace(source, "https://another.example/docs"), "1.0.0", [source]),
  ).toThrow(/source/i);
});

test("a missing section identifies the heading", () => {
  expect(() => checkDigest(digest.replace("## MCP", "## Other"), "1.0.0", [source])).toThrow(/MCP/);
});

test("model availability requires both the configured provider and exact model", () => {
  expect(() => modelAvailable("opencode-go deepseek-v4.1-flash-free\nopencode deepseek-v4.1-flash")).toThrow(
    /opencode-go\/deepseek-v4.1-flash/,
  );
  expect(() => modelAvailable("opencode-go  deepseek-v4.1-flash   1M")).not.toThrow();
});
