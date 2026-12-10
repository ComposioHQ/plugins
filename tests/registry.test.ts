import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, layer, test } from "@voila.dev/effect-bun-test";
import { Effect, FileSystem, Schema } from "effect";
import { mcpUrls } from "../src/harness/plugin";
import { harnesses } from "../src/harness/registry";

test("each harness declares its hosted MCP capability", () => {
  const urls = Object.fromEntries(harnesses.map((h) => [h.id, h.mcp?.url ?? null]));

  expect(harnesses.map((h) => h.id).sort()).toEqual(["antigravity", "claude", "codex", "grok", "pi"]);
  expect(urls).toEqual({
    claude: mcpUrls.claude,
    codex: mcpUrls.openai,
    antigravity: mcpUrls.default,
    grok: mcpUrls.default,
    pi: null,
  });
});

const ServerConfig = Schema.fromJsonString(
  Schema.Struct({
    mcpServers: Schema.Struct({
      composio: Schema.Struct({
        url: Schema.optionalKey(Schema.String),
        serverUrl: Schema.optionalKey(Schema.String),
      }),
    }),
  }),
);

const decodeJson = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));
const decodeServer = Schema.decodeUnknownEffect(ServerConfig);

layer(BunServices.layer, { excludeTestServices: true })((it) => {
  it.effect.each(harnesses)(
    "$id shares the skill tree and exposes its MCP capability",
    Effect.fnUntraced(function* (host) {
      const fs = yield* FileSystem.FileSystem;

      yield* Effect.forEach(
        [host.manifest, ...host.marketplaces],
        Effect.fnUntraced(function* (file) {
          expect(yield* decodeJson(yield* fs.readFileString(file))).toBeObject();
        }),
        { discard: true },
      );
      expect(yield* fs.realPath(host.skills)).toEqual(yield* fs.realPath("skills"));

      if (host.mcp === null) {
        expect(host.id).toBe("pi");
      } else {
        const {
          mcpServers: { composio },
        } = yield* decodeServer(yield* fs.readFileString(host.mcp.file));

        expect<unknown>(composio.url ?? composio.serverUrl).toBe(host.mcp.url);
      }
    }),
  );
});
