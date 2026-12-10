import { Config, Effect, Option, Path, Queue, Schema, Stream } from "effect";
import { ChildProcess } from "effect/process";
import { capture } from "../process";
import type { Cell } from "./cell";
import { qualified, plugin, type Harness } from "./registry";
import { readLockedToolVersions } from "./tool-versions";

export type InstallResult =
  | { status: "passed"; binary: string }
  | { status: "blocked" | "failed"; reason: string; detail?: string };

class HarnessInstallError extends Schema.TaggedError<HarnessInstallError>()("HarnessInstallError", {
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

const CodexMessage = Schema.fromJsonString(Schema.Struct({
  id: Schema.optionalKey(Schema.Unknown),
  error: Schema.optionalKey(Schema.Unknown),
  result: Schema.optionalKey(Schema.Unknown),
}));

const CodexListing = Schema.Struct({
  data: Schema.NonEmptyArray(Schema.Struct({
    errors: Schema.Array(Schema.Unknown),
    skills: Schema.Array(Schema.Struct({
      enabled: Schema.Boolean,
      pluginId: Schema.optionalKey(Schema.NullOr(Schema.String)),
      name: Schema.String,
    })),
  })),
});

const PiMessage = Schema.fromJsonString(Schema.Struct({
  id: Schema.optionalKey(Schema.Unknown),
  success: Schema.optionalKey(Schema.Boolean),
  data: Schema.optionalKey(Schema.Unknown),
}));

const PiListing = Schema.Struct({
  commands: Schema.Array(Schema.Struct({
    source: Schema.String,
    sourceInfo: Schema.optionalKey(Schema.Struct({ origin: Schema.optionalKey(Schema.String) })),
    name: Schema.String,
  })),
});

const AntigravityListing = Schema.fromJsonString(Schema.Array(Schema.Struct({
  name: Schema.String,
  enabled: Schema.Boolean,
  skills: Schema.optionalKey(Schema.Array(Schema.String)),
})));

const GrokListing = Schema.fromJsonString(Schema.Struct({
  skills: Schema.Array(Schema.Struct({
    source: Schema.Struct({ type: Schema.String, plugin_name: Schema.optionalKey(Schema.String) }),
    name: Schema.String,
  })),
}));

const run = (command: ChildProcess.Command, timeout: "5 seconds" | "45 seconds") =>
  Effect.gen(function* () {
    const { stdout, stderr, exitCode } = yield* capture(command, 8 * 1024 * 1024);
    if (exitCode !== 0) {
      return yield* new HarnessInstallError({
        message: stderr.toString("utf8").trim() || stdout.toString("utf8").trim() || "Process exited " + exitCode,
      });
    }
    return stdout.toString("utf8");
  }).pipe(Effect.timeout(timeout));

// The server stops processing pending requests at EOF. Keep stdin open until it replies.
const codexSkills = (binary: string, args: string[], cell: Cell) =>
  Effect.gen(function* () {
    const requests = yield* Queue.unbounded<Uint8Array>();
    const encoder = new TextEncoder();
    const send = (message: object) => Queue.offer(requests, encoder.encode(JSON.stringify(message) + "\n"));
    const server = yield* ChildProcess.make(binary, args, {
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
      Stream.mapEffect((line) => Schema.decodeUnknownEffect(CodexMessage)(line)),
      Stream.filterEffect((response) => Effect.gen(function* () {
        if (response.error) {
          return yield* new HarnessInstallError({ message: JSON.stringify(response.error), cause: response.error });
        }
        if (response.id === 1) {
          yield* send({ method: "initialized" });
          yield* send({ id: 2, method: "skills/list", params: { cwds: [cell.cwd], forceReload: true } });
        }
        return response.id === 2;
      })),
      Stream.runHead,
    );
    if (Option.isNone(reply)) {
      return yield* new HarnessInstallError({ message: "Codex closed before returning the skill listing" });
    }
    const { data: [listing] } = yield* Schema.decodeUnknownEffect(CodexListing)(reply.value.result);
    if (listing.errors.length) {
      return yield* new HarnessInstallError({ message: JSON.stringify(listing.errors), cause: listing.errors });
    }
    return listing.skills.filter((skill) => skill.enabled && skill.pluginId === qualified).map((skill) => skill.name);
  }).pipe(Effect.scoped, Effect.timeout("25 seconds"));

const listedNames = (host: Exclude<Harness["id"], "codex">, listing: string) =>
  Effect.gen(function* () {
    switch (host) {
      case "claude": {
        const inventory = listing.match(/^[ \t]*Skills \(\d+\)[ \t]*([^\n]*)$/m);
        return inventory ? inventory[1].trim().split(/[,\s]+/) : [];
      }
      case "pi": {
        const messages = yield* Effect.forEach(listing.trim().split("\n"), (line) => Schema.decodeUnknownEffect(PiMessage)(line));
        const response = messages.find((message) => message.id === "probe" && message.success);
        if (!response) return [];
        const { commands } = yield* Schema.decodeUnknownEffect(PiListing)(response.data);
        return commands
          .filter((command) => command.source === "skill" && command.sourceInfo?.origin === "package")
          .map((command) => command.name);
      }
      case "antigravity": {
        const plugins = yield* Schema.decodeUnknownEffect(AntigravityListing)(listing);
        return plugins.filter((item) => item.enabled && item.name === plugin).flatMap((item) => item.skills ?? []);
      }
      case "grok": {
        const { skills } = yield* Schema.decodeUnknownEffect(GrokListing)(listing);
        return skills
          .filter((skill) => skill.source.type === "plugin" && skill.source.plugin_name === plugin)
          .map((skill) => skill.name);
      }
    }
  });

export const installAndList = (host: Harness, source: string, cell: Cell, searchPath?: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const root = path.resolve(import.meta.dir, "../..");
    const hostPath = searchPath === undefined ? yield* Config.option(Config.String("PATH")) : Option.some(searchPath);
    let binary = Bun.which(host.binary, { PATH: Option.getOrUndefined(hostPath) });
    if (searchPath === undefined) {
      // Resolve mise shims before moving the child into its isolated working directory.
      const mise = Bun.which("mise", { PATH: Option.getOrUndefined(hostPath) });
      if (mise) {
        const resolved = yield* run(ChildProcess.make(mise, ["which", host.binary], {
          cwd: root,
          stdin: "ignore",
          forceKillAfter: "1 second",
        }), "5 seconds").pipe(Effect.orElseSucceed(() => ""));
        if (resolved.trim()) binary = resolved.trim();
      }
    }
    if (!binary) {
      return { status: "blocked", reason: "host-not-installed", detail: host.binary } satisfies InstallResult;
    }

    const runHost = (args: string[], input?: string) =>
      run(ChildProcess.make(binary, args, {
        cwd: cell.cwd,
        env: cell.env,
        stdin: input === undefined ? "ignore" : Stream.make(new TextEncoder().encode(input)),
        forceKillAfter: "1 second",
      }), "45 seconds");

    const reported = (yield* runHost(["--version"])).trim();
    const versions = yield* readLockedToolVersions(root);
    const expected = versions[host.binary];
    if (!expected) {
      return yield* new HarnessInstallError({ message: "Missing lockfile entry for " + host.binary });
    }
    if (reported.match(/\b\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\b/)?.[0] !== expected) {
      return {
        status: "blocked",
        reason: "host-version-mismatch",
        detail: "expected " + expected + ", got " + reported,
      } satisfies InstallResult;
    }

    for (const args of host.install(path.resolve(source))) yield* runHost(args);
    let listing: string;
    let names: string[];
    if (host.id === "codex") {
      names = yield* codexSkills(binary, host.list, cell);
      listing = JSON.stringify(names);
    } else {
      const input = host.id === "pi" ? '{"id":"probe","type":"get_commands"}\n' : undefined;
      listing = yield* runHost(host.list, input);
      names = yield* listedNames(host.id, listing);
    }
    const wanted = host.id === "codex" ? plugin + ":" + plugin : host.id === "pi" ? "skill:" + plugin : plugin;
    if (names.filter((name) => name === wanted).length !== 1) {
      return { status: "failed", reason: "skill-count-mismatch", detail: listing.trim() } satisfies InstallResult;
    }
    return { status: "passed", binary } satisfies InstallResult;
  }).pipe(Effect.catch((error) => Effect.succeed<InstallResult>({
    status: "failed",
    reason: "install-or-list-failed",
    detail: String(error),
  })));
