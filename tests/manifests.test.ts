import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, test } from "bun:test";
import { Effect, FileSystem, Path, Schema } from "effect";
import { harnesses } from "../src/harness/registry";
import { runScript } from "./command";

const decodeManifest = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)));

const fixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repo = path.join(import.meta.dir, "..");
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "parity-" });
  const files = new Set([
    "skills",
    ...harnesses.flatMap((host) => [host.manifest, ...host.marketplaces, ...(host.mcp ? [host.mcp.file] : [])]),
  ]);

  for (const file of files) {
    const dest = path.join(root, file);

    yield* fs.makeDirectory(path.dirname(dest), { recursive: true });
    yield* fs.copy(path.join(repo, file), dest);
  }

  const patch = (file: string, changes: Record<string, unknown>) =>
    Effect.gen(function* () {
      const target = path.join(root, file);
      const data = yield* fs.readFileString(target).pipe(Effect.flatMap(decodeManifest));

      yield* fs.writeFileString(target, JSON.stringify({ ...data, ...changes }));
    });

  return {
    check: runScript(root, path.join(repo, "src/manifests/check.ts")),
    patch,
    remove: (file: string) => fs.remove(path.join(root, file)),
    write: (file: string, content: string) => fs.writeFileString(path.join(root, file), content),
  };
});

test("a matching static plugin passes silently", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { check } = yield* fixture;
      const result = yield* check;

      expect(result.exitCode).toBe(0);
      expect(result.stdout + result.stderr).toBe("");
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));

test.each([
  [".claude-plugin/plugin.json", { version: "0.0.0" }],
  [".grok-plugin/plugin.json", { skills: "./elsewhere" }],
  ["package.json", { pi: { skills: ["./skills/composio"] } }],
  [".claude-plugin/plugin.json", { mcpServers: "./.grok-plugin/servers.json" }],
  [".codex-plugin/servers.json", { mcpServers: { composio: { type: "http", url: "https://example.invalid" } } }],
  [
    ".claude-plugin/servers.json",
    { mcpServers: { composio: { type: "http", url: "https://connect.composio.dev/mcp" } } },
  ],
  [
    ".codex-plugin/servers.json",
    { mcpServers: { composio: { type: "http", url: "https://connect.composio.dev/mcp" } } },
  ],
  ["mcp_config.json", { mcpServers: { composio: { serverUrl: "https://connect.composio.dev/mcp/claude" } } }],
  [
    ".agents/plugins/marketplace.json",
    { plugins: [{ name: "composio", source: { source: "local", path: "./elsewhere" } }] },
  ],
  ["package.json", { dependencies: { runtime: "1" } }],
  ["package.json", { scripts: { prepare: "node setup.js" } }],
  ["package.json", { pi: { skills: ["./skills"], extensions: ["./entry.ts"] } }],
] as const)("reports inconsistent or executable declarations in %s", (path, changes) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { patch, check } = yield* fixture;

      yield* patch(path, changes);
      const result = yield* check;

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(path);
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ),
);

test("a missing manifest names the harness and file", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { remove, check } = yield* fixture;

      yield* remove(".antigravity-plugin/plugin.json");
      expect((yield* check).stderr).toMatch(/antigravity.*\.antigravity-plugin\/plugin.json/i);
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));

test("an unreadable manifest reports only its read failure", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { remove, check } = yield* fixture;

      yield* remove(".claude-plugin/plugin.json");
      const lines = (yield* check).stderr.split("\n").filter((line) => line.includes(".claude-plugin/plugin.json"));

      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain("NotFound");
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));

test("an invalid package version skips the harness version comparisons", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { patch, check } = yield* fixture;

      yield* patch("package.json", { version: "next" });
      const result = yield* check;

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("pi package.json: expected an x.y.z version");
      expect(result.stderr).not.toContain("expected version");
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));

test("rejects hooks nested in a skill", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { write, check } = yield* fixture;

      yield* write("skills/composio/hooks.json", "{}");
      expect((yield* check).stderr).toContain("skills/composio/hooks.json");
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));
