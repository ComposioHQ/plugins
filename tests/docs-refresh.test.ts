import { expect, test } from "bun:test";
import { Effect } from "effect";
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

test("each claim needs its own citation", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      yield* checkDigest(digest, "1.0.0", [source]);
      const missing = yield* Effect.flip(checkDigest(digest + "\n- Another claim.", "1.0.0", [source]));

      expect(missing.message).toMatch(/source/i);
      const unofficial = yield* Effect.flip(
        checkDigest(digest.replace(source, "https://another.example/docs"), "1.0.0", [source]),
      );

      expect(unofficial.message).toMatch(/source/i);
    }),
  ));

test("a missing section identifies the heading", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const error = yield* Effect.flip(checkDigest(digest.replace("## MCP", "## Other"), "1.0.0", [source]));

      expect(error.message).toMatch(/MCP/);
    }),
  ));

test("model availability requires both the configured provider and exact model", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        modelAvailable("opencode-go deepseek-v4.1-flash-free\nopencode deepseek-v4.1-flash"),
      );

      expect(error.message).toMatch(/opencode-go\/deepseek-v4.1-flash/);
      yield* modelAvailable("opencode-go  deepseek-v4.1-flash   1M");
    }),
  ));
