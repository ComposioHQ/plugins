import { Effect, Schema } from "effect";
import type { Harness } from "../harness";
import { plugin } from "../plugin";
import { observeRouting } from "./transcript";

const decodeMessage = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Struct({
  id: Schema.optionalKey(Schema.Unknown),
  success: Schema.optionalKey(Schema.Boolean),
  data: Schema.optionalKey(Schema.Unknown),
})));

const decodeListing = Schema.decodeUnknownEffect(Schema.Struct({
  commands: Schema.Array(Schema.Struct({
    source: Schema.String,
    sourceInfo: Schema.optionalKey(Schema.Struct({ origin: Schema.optionalKey(Schema.String) })),
    name: Schema.String,
  })),
}));

export const pi: Harness = {
  id: "pi",
  binary: "pi",
  configEnv: "PI_CODING_AGENT_DIR",
  manifest: "package.json",
  marketplaces: [],
  skills: "skills",
  mcp: null,
  credentials: ["ANTHROPIC_API_KEY"],
  installCommands: source => [["install", source]],
  headlessArgs: prompt => ["-p", "--mode", "json", "--no-session", "--model", "anthropic/claude-sonnet-4-6", prompt],
  listSkills: ({ run }) => Effect.gen(function* () {
    const detail = yield* run(["--mode", "rpc", "--no-session"], '{"id":"probe","type":"get_commands"}\n');
    const messages = yield* Effect.forEach(detail.trim().split("\n"), line => decodeMessage(line));
    const response = messages.find(message => message.id === "probe" && message.success);
    if (!response) return { names: [], detail };
    const { commands } = yield* decodeListing(response.data);
    const names = commands.filter(command => command.source === "skill" && command.sourceInfo?.origin === "package")
      .map(command => command.name);
    return { names, detail };
  }),
  isInstalledSkill: name => name === `skill:${plugin}`,
  checkManifest(tree, pkg) {
    const { id, manifest, skills } = this;
    return Effect.gen(function* () {
      const location = `${id} ${manifest}`;
      if (!(yield* tree.hasSharedSkills(pkg?.pi?.skills, skills))) {
        tree.report(location, "expected exactly the shared skills/ directory");
      }
      if (pkg?.hooks !== undefined || pkg?.pi?.extensions !== undefined) {
        tree.report(location, "remove executable hooks or extensions");
      }
    });
  },
  observeRouting,
  docsSources: version => ["packages", "skills", "cli", "mcp"].map(
    page => `https://raw.githubusercontent.com/earendil-works/pi/v${version}/packages/coding-agent/docs/${page}.md`,
  ),
};
