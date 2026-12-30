import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, it } from "@voila.dev/effect-bun-test";
import { Effect, Layer, Option, Redacted } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { checkListing, pinnedCommit } from "../src/delivery/listing-check";
import type { Listing } from "../src/delivery/listings";
import { probeMcp } from "../src/delivery/mcp-probe";

type Route = () => Response;

const json =
  (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  () =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

// Answers each request from a table keyed by method and URL. Unknown requests get a 404.
const serve = (routes: Record<string, Route>) =>
  Layer.mergeAll(
    BunServices.layer,
    Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((request, url) => {
        const route = routes[request.method + " " + url.toString()] ?? (() => new Response("missing", { status: 404 }));

        return Effect.succeed(HttpClientResponse.fromWeb(request, route()));
      }),
    ),
  );

const mcp = "https://mcp.example.test/mcp";
const metadata = "https://mcp.example.test/.well-known/oauth-protected-resource/mcp";
const challenge = { "www-authenticate": `Bearer error="unauthorized", resource_metadata="${metadata}"` };
const signIn = {
  ["POST " + mcp]: json({ error: "Authorization required" }, 401, challenge),
  ["GET " + metadata]: json({ resource: mcp, authorization_servers: ["https://auth.example.test"] }),
  ["GET https://auth.example.test/.well-known/oauth-authorization-server"]: json({
    authorization_endpoint: "https://auth.example.test/authorize",
    token_endpoint: "https://auth.example.test/token",
    registration_endpoint: "https://auth.example.test/register",
  }),
} satisfies Record<string, Route>;

it.effect(
  "an address passes when an unauthenticated client can find where to sign in",
  Effect.fnUntraced(function* () {
    const report = yield* probeMcp(mcp, Option.none()).pipe(Effect.provide(serve(signIn)));

    expect(report).toEqual({ url: mcp, signIn: true, tools: null, findings: [] });
  }),
);

it.effect(
  "a server error fails the address instead of counting as a sign-in challenge",
  Effect.fnUntraced(function* () {
    const report = yield* probeMcp(mcp, Option.none()).pipe(
      Effect.provide(serve({ ...signIn, ["POST " + mcp]: json({}, 503) })),
    );

    expect(report.signIn).toBe(false);
    expect(report.findings).toEqual([{ level: "fail", message: expect.stringContaining("server error 503") }]);
  }),
);

it.effect(
  "sign-in metadata must describe the probed address and let new clients register",
  Effect.fnUntraced(function* () {
    const otherResource = yield* probeMcp(mcp, Option.none()).pipe(
      Effect.provide(
        serve({
          ...signIn,
          ["GET " + metadata]: json({ resource: mcp + "/other", authorization_servers: ["https://auth.example.test"] }),
        }),
      ),
    );
    const noRegistration = yield* probeMcp(mcp, Option.none()).pipe(
      Effect.provide(
        serve({
          ...signIn,
          ["GET https://auth.example.test/.well-known/oauth-authorization-server"]: json({
            authorization_endpoint: "https://auth.example.test/authorize",
            token_endpoint: "https://auth.example.test/token",
          }),
        }),
      ),
    );

    expect(otherResource.findings[0]?.message).toContain("not " + mcp);
    expect(noRegistration.findings[0]?.message).toContain("no way for a new MCP client to register");
  }),
);

const toolsReply = (tools: readonly string[]) => () =>
  new Response(
    "event: message\ndata: " +
      JSON.stringify({ jsonrpc: "2.0", id: 2, result: { tools: tools.map((name) => ({ name })) } }) +
      "\n\n",
    { headers: { "content-type": "text/event-stream" } },
  );

// The fake server cannot tell requests to the same URL apart, so each one answers in the order the probe sends them.
const sequence = (...replies: Route[]) => {
  let index = 0;

  return () => replies[Math.min(index++, replies.length - 1)]();
};

it.effect(
  "with an API key, the address must list at least one tool",
  Effect.fnUntraced(function* () {
    const key = Option.some(Redacted.make("test-key"));
    const handshake = json({ jsonrpc: "2.0", id: 1, result: {} }, 200, { "mcp-session-id": "session" });

    const accepted = () => new Response(null, { status: 202 });

    const unauthenticated = signIn["POST " + mcp];
    const listed = yield* probeMcp(mcp, key).pipe(
      Effect.provide(
        serve({ ...signIn, ["POST " + mcp]: sequence(unauthenticated, handshake, accepted, toolsReply(["A", "B"])) }),
      ),
    );
    const empty = yield* probeMcp(mcp, key).pipe(
      Effect.provide(
        serve({ ...signIn, ["POST " + mcp]: sequence(unauthenticated, handshake, accepted, toolsReply([])) }),
      ),
    );

    expect(listed).toEqual({ url: mcp, signIn: true, tools: 2, findings: [] });
    expect(empty.findings[0]?.message).toContain("listed no tools");
  }),
);

it("a Cursor listing page names the pinned commit of the listed repository", () => {
  const sha = "b".repeat(40);
  const page =
    `\\"gitUrl\\":\\"https://github.com/acme/other\\",\\"gitRef\\":\\"${"a".repeat(40)}\\"` +
    `,\\"gitUrl\\":\\"https://github.com/acme/plugin\\",\\"gitRef\\":\\"${sha}\\"`;

  expect(pinnedCommit(page, "acme/plugin")).toEqual(Option.some(sha));
  expect(pinnedCommit("<html></html>", "acme/plugin")).toEqual(Option.none());
});

const sha = "c".repeat(40);
const listing: Listing = {
  marketplace: "Cursor",
  repo: "acme/plugin",
  source: { kind: "cursor-page", url: "https://cursor.example.test/marketplace/acme" },
  root: "",
  manifest: ".cursor-plugin/plugin.json",
  mcpServers: true,
  expectedUrl: mcp,
};
const pinnedListing = (mcpServers: string, url = mcp) =>
  ({
    ["GET " + "https://cursor.example.test/marketplace/acme"]: () =>
      new Response(`\\"gitUrl\\":\\"https://github.com/acme/plugin\\",\\"gitRef\\":\\"${sha}\\"`),
    [`GET https://api.github.com/repos/acme/plugin/commits/${sha}`]: json({
      sha,
      commit: { committer: { date: "2026-06-29T10:00:00Z" } },
    }),
    [`GET https://api.github.com/repos/acme/plugin/compare/${sha}...HEAD`]: json({ ahead_by: 3 }),
    [`GET https://raw.githubusercontent.com/acme/plugin/${sha}/.cursor-plugin/plugin.json`]: json({ mcpServers }),
    [`GET https://raw.githubusercontent.com/acme/plugin/${sha}/mcp.json`]: json({ mcpServers: { acme: { url } } }),
  }) satisfies Record<string, Route>;

it.effect(
  "a listing reports the commit it installs and the MCP address that commit declares",
  Effect.fnUntraced(function* () {
    const report = yield* checkListing(listing, Option.none()).pipe(Effect.provide(serve(pinnedListing("./mcp.json"))));

    expect(report.installed).toEqual({ sha, date: "2026-06-29T10:00:00Z", behind: 3 });
    expect(report.urls).toEqual([mcp]);
    expect(report.findings).toEqual([]);
  }),
);

it.effect(
  "an MCP path outside the plugin fails, and a different address only warns",
  Effect.fnUntraced(function* () {
    const outside = yield* checkListing(listing, Option.none()).pipe(
      Effect.provide(serve(pinnedListing("../mcp.json"))),
    );
    const moved = yield* checkListing(listing, Option.none()).pipe(
      Effect.provide(serve(pinnedListing("mcp.json", "https://elsewhere.example.test/mcp"))),
    );

    expect(outside.findings).toEqual([
      { level: "fail", message: expect.stringContaining("outside the plugin directory") },
    ]);
    expect(moved.findings).toEqual([
      { level: "warn", message: expect.stringContaining("while this repository uses " + mcp) },
    ]);
  }),
);

it.effect(
  "a listing page that no longer names a commit fails the listing",
  Effect.fnUntraced(function* () {
    const report = yield* checkListing(listing, Option.none()).pipe(
      Effect.provide(
        serve({
          ...pinnedListing("./mcp.json"),
          ["GET https://cursor.example.test/marketplace/acme"]: () => new Response("<html></html>"),
        }),
      ),
    );

    expect(report.installed).toBeNull();
    expect(report.findings[0]?.message).toContain("no longer names a commit of acme/plugin");
  }),
);
