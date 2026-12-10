import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, test } from "bun:test";
import { Effect, FileSystem, Schema } from "effect";
import { harnesses, mcpUrls } from "../src/harness/registry";

test("Claude and Codex use their marketplace MCP endpoints and the rest use the general one", () => {
  const urls = Object.fromEntries(harnesses.map(h => [h.id, h.mcpUrl]));
  expect(urls).toEqual({
    claude: mcpUrls.claude, codex: mcpUrls.openai, antigravity: mcpUrls.default, grok: mcpUrls.default, pi: null,
  });
});

const ServerConfig = Schema.fromJsonString(Schema.Struct({
  mcpServers: Schema.Struct({
    composio: Schema.Struct({
      url: Schema.optionalKey(Schema.String),
      serverUrl: Schema.optionalKey(Schema.String),
    }),
  }),
}));

test("five installable harnesses share the skill tree and expose their MCP capability", () =>
  Effect.runPromise(Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const decodeJson = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));
    const decodeServer = Schema.decodeUnknownEffect(ServerConfig);
    expect(harnesses.map(h => h.id).sort()).toEqual(["antigravity", "claude", "codex", "grok", "pi"]);
    for (const host of harnesses) {
      for (const file of [host.manifest, ...host.marketplaces]) {
        expect(yield* decodeJson(yield* fs.readFileString(file))).toBeObject();
      }
      expect(yield* fs.realPath(host.skills)).toEqual(yield* fs.realPath("skills"));
      if (host.mcp === null) {
        expect(host.id).toBe("pi");
      } else {
        const { mcpServers: { composio } } = yield* decodeServer(yield* fs.readFileString(host.mcp));
        expect<unknown>(composio.url ?? composio.serverUrl).toBe(host.mcpUrl);
      }
    }
  }).pipe(Effect.provide(BunServices.layer))));
