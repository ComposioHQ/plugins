import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, layer } from "@voila.dev/effect-bun-test";
import { Effect, FileSystem, Path, Schema } from "effect";
import { harnesses } from "../src/harness/registry";
import { runScript } from "./command";

const decodeManifest = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)));

const fixture = Effect.fnUntraced(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repo = path.join(import.meta.dir, "..");
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "parity-" });
  const files = new Set([
    "skills",
    ...harnesses.flatMap((host) => [host.manifest, ...host.marketplaces, ...(host.mcp ? [host.mcp.file] : [])]),
  ]);

  yield* Effect.forEach(
    files,
    Effect.fnUntraced(function* (file) {
      const dest = path.join(root, file);

      yield* fs.makeDirectory(path.dirname(dest), { recursive: true });
      yield* fs.copy(path.join(repo, file), dest);
    }),
    { discard: true },
  );

  const patch = Effect.fnUntraced(function* (file: string, changes: Record<string, unknown>) {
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

layer(BunServices.layer, { excludeTestServices: true })((it) => {
  it.effect(
    "a matching static plugin passes silently",
    Effect.fnUntraced(function* () {
      const { check } = yield* fixture();
      const result = yield* check;

      expect(result.exitCode).toBe(0);
      expect(result.stdout + result.stderr).toBe("");
    }),
  );

  const inconsistentDeclarations = [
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
  ] as const;

  it.effect.each(inconsistentDeclarations.map(([path, changes]) => ({ path, changes })))(
    "reports inconsistent or executable declarations in $path",
    Effect.fnUntraced(function* ({ path, changes }) {
      const { patch, check } = yield* fixture();

      yield* patch(path, changes);
      const result = yield* check;

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(path);
    }),
  );

  it.effect(
    "a missing manifest names the harness and file",
    Effect.fnUntraced(function* () {
      const { remove, check } = yield* fixture();

      yield* remove(".antigravity-plugin/plugin.json");
      expect((yield* check).stderr).toMatch(/antigravity.*\.antigravity-plugin\/plugin.json/i);
    }),
  );

  it.effect(
    "an unreadable manifest reports only its read failure",
    Effect.fnUntraced(function* () {
      const { remove, check } = yield* fixture();

      yield* remove(".claude-plugin/plugin.json");
      const lines = (yield* check).stderr.split("\n").filter((line) => line.includes(".claude-plugin/plugin.json"));

      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain("NotFound");
    }),
  );

  it.effect(
    "an invalid package version skips the harness version comparisons",
    Effect.fnUntraced(function* () {
      const { patch, check } = yield* fixture();

      yield* patch("package.json", { version: "next" });
      const result = yield* check;

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("pi package.json: expected an x.y.z version");
      expect(result.stderr).not.toContain("expected version");
    }),
  );

  it.effect(
    "rejects hooks nested in a skill",
    Effect.fnUntraced(function* () {
      const { write, check } = yield* fixture();

      yield* write("skills/composio/hooks.json", "{}");
      expect((yield* check).stderr).toContain("skills/composio/hooks.json");
    }),
  );
});
