import { Effect, Option, Queue, Schema, Stream } from "effect";
import { ChildProcess } from "effect/process";
import { checkMarketplacePlugin, localMarketplacePath } from "../../manifests/native";
import { HarnessInstallError, type Harness, type McpConfig } from "../harness";
import { mcpUrls, plugin, qualified } from "../plugin";
import { hasCompletedTurn, observeRouting } from "./transcript";

const decodeMessage = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      id: Schema.optionalKey(Schema.Unknown),
      error: Schema.optionalKey(Schema.Unknown),
      result: Schema.optionalKey(Schema.Unknown),
    }),
  ),
);

const decodeListing = Schema.decodeUnknownEffect(
  Schema.Struct({
    data: Schema.NonEmptyArray(
      Schema.Struct({
        errors: Schema.Array(Schema.Unknown),
        skills: Schema.Array(
          Schema.Struct({
            enabled: Schema.Boolean,
            pluginId: Schema.optionalKey(Schema.NullOr(Schema.String)),
            name: Schema.String,
          }),
        ),
      }),
    ),
  }),
);

// The server stops processing pending requests at EOF. Keep stdin open until it replies.
const listSkills: Harness["listSkills"] = ({ binary, cell }) =>
  Effect.gen(function* () {
    const requests = yield* Queue.unbounded<Uint8Array>();
    const encoder = new TextEncoder();

    const send = (message: object) => Queue.offer(requests, encoder.encode(JSON.stringify(message) + "\n"));

    const server = yield* ChildProcess.make(binary, ["app-server", "--stdio"], {
      cwd: cell.cwd,
      env: cell.env,
      stdin: Stream.fromQueue(requests),
      stderr: "ignore",
      forceKillAfter: "1 second",
    });

    yield* send({
      id: 1,
      method: "initialize",
      params: { clientInfo: { name: "plugin-check", version: "1" }, capabilities: { experimentalApi: true } },
    });
    const reply = yield* server.stdout.pipe(
      Stream.decodeText,
      Stream.splitLines,
      Stream.mapEffect((line) => decodeMessage(line)),
      Stream.filterEffect((response) =>
        Effect.gen(function* () {
          if (response.error) {
            return yield* new HarnessInstallError({ message: JSON.stringify(response.error), cause: response.error });
          }

          if (response.id === 1) {
            yield* send({ method: "initialized" });
            yield* send({ id: 2, method: "skills/list", params: { cwds: [cell.cwd], forceReload: true } });
          }

          return response.id === 2;
        }),
      ),
      Stream.runHead,
    );

    if (Option.isNone(reply)) {
      return yield* new HarnessInstallError({ message: "Codex closed before returning the skill listing" });
    }

    const {
      data: [listing],
    } = yield* decodeListing(reply.value.result);

    if (listing.errors.length) {
      return yield* new HarnessInstallError({ message: JSON.stringify(listing.errors), cause: listing.errors });
    }

    const names = listing.skills
      .filter((skill) => skill.enabled && skill.pluginId === qualified)
      .map((skill) => skill.name);

    return { names, detail: JSON.stringify(names) };
  }).pipe(Effect.scoped, Effect.timeout("25 seconds"));

const mcp: McpConfig = { file: ".codex-plugin/servers.json", url: mcpUrls.openai };

export const codex: Harness = {
  id: "codex",
  binary: "codex",
  configEnv: "CODEX_HOME",
  manifest: ".codex-plugin/plugin.json",
  marketplaces: [".agents/plugins/marketplace.json"],
  skills: "skills",
  rules: [],
  mcp,
  credentials: ["OPENAI_API_KEY", "CODEX_API_KEY"],
  installCommands: (source) => [
    ["plugin", "marketplace", "add", source],
    ["plugin", "add", qualified],
  ],
  headlessArgs: (prompt, model) => [
    "exec",
    "--json",
    "--sandbox",
    "workspace-write",
    "--skip-git-repo-check",
    "-c",
    "allow_login_shell=false",
    ...(model === undefined ? [] : ["--model", model]),
    prompt,
  ],
  listSkills,
  isInstalledSkill: (name) => name === `${plugin}:${plugin}`,
  checkManifest(tree, pkg) {
    return checkMarketplacePlugin(tree, this, mcp, pkg.version, localMarketplacePath);
  },
  observeRouting,
  hasCompletedTurn,
  docsSources: () => [
    "https://developers.openai.com/plugins/build/plugins.md",
    "https://developers.openai.com/codex/noninteractive.md",
    "https://developers.openai.com/codex/config-basic.md",
    "https://developers.openai.com/codex/cli/reference.md",
  ],
};
