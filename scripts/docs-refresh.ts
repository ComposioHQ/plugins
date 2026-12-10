import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Clock, Console, Effect, FileSystem, Path, Schema, Stdio, Stream } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { ChildProcess } from "effect/process";

import { harnesses } from "../src/harness/registry";
import { capture } from "../src/process";
import { readLockedToolVersions } from "../src/harness/tool-versions";

const model = "opencode-go/deepseek-v4.1-flash";
const headings = [
  "Manifest",
  "Skills",
  "MCP",
  "Hooks",
  "Install and list",
  "Configuration",
  "Headless mode",
  "Naming",
] as const;
const verification = "Verified on binary";

class DocsRefreshError extends Schema.TaggedError<DocsRefreshError>()("DocsRefreshError", {
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

const fact = Schema.Struct({
  claim: Schema.String.check(Schema.makeFilter((value: string) => value.trim().length > 0 && !/[\r\n]/.test(value))),
  source: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});
const decodeFacts = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Record(Schema.Literals(headings), fact)));

function sourcesFor(name: string, version: string): string[] {
  const piDocs =
    "https://raw.githubusercontent.com/earendil-works/pi/v" + version + "/packages/coding-agent/docs/";
  const grokDocs =
    "https://raw.githubusercontent.com/xai-org/grok-build/main/crates/codegen/xai-grok-pager/docs/user-guide/";
  const sources: Record<string, string[]> = {
    claude: ["plugins-reference", "plugins/cli-reference", "headless", "env-vars"].map(
      (page) => "https://code.claude.com/docs/en/" + page + ".md",
    ),
    codex: [
      "https://developers.openai.com/plugins/build/plugins.md",
      "https://developers.openai.com/codex/noninteractive.md",
      "https://developers.openai.com/codex/config-basic.md",
      "https://developers.openai.com/codex/cli/reference.md",
    ],
    pi: ["packages", "skills", "cli", "mcp"].map((page) => piDocs + page + ".md"),
    antigravity: ["build-plugins", "cli/headless"].map(
      (page) => "https://antigravity.google/docs/" + page + ".md",
    ),
    grok: [
      "https://raw.githubusercontent.com/xai-org/plugin-marketplace/main/README.md",
      grokDocs + "09-plugins.md",
      grokDocs + "14-headless-mode.md",
    ],
    opencode: ["plugins", "build/plugins", "skills", "mcp-servers", "cli/commands"].map(
      (page) => "https://opencode.ai/docs/" + page + ".md",
    ),
  };
  return sources[name];
}

export const modelAvailable = (listing: string) => Effect.gen(function* () {
  const available = listing
    .split(/\r?\n/)
    .some((row) => row.trim().split(/\s+/).slice(0, 2).join("/") === model);
  if (!available)
    return yield* new DocsRefreshError({
      message: "Pi must list " + model + ". Check pi --list-models and the configured provider.",
    });
});

export const checkDigest = (markdown: string, version: string, sources: readonly string[]) => Effect.gen(function* () {
  const lines = markdown
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim());
  if (
    !lines[0]?.startsWith("# ") ||
    !lines[1]?.startsWith("Version " + version + " · ") ||
    !/^Version \S+ · \d{4}-\d{2}-\d{2}$/.test(lines[1])
  ) {
    return yield* new DocsRefreshError({ message: "Expected a dated digest for locked version " + version });
  }
  const sections = [...headings, verification];
  for (const heading of sections) {
    const index = lines.indexOf("## " + heading);
    if (index < 0 || !lines[index + 1]?.startsWith("- "))
      return yield* new DocsRefreshError({ message: "Missing heading or claim for " + heading });
  }
  for (const line of lines.slice(2)) {
    if (sections.some((heading) => line === "## " + heading)) continue;
    const link = /^- .+\[Source\]\((https:\/\/[^)]+)\)$/.exec(line);
    if (!link || !sources.includes(link[1])) return yield* new DocsRefreshError({ message: "Claim needs an official source URL: " + line });
  }
});

const runPi = (args: string[], input?: string) => Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "docs-refresh-" });
  const result = yield* capture(ChildProcess.make(
    "pi",
    [
      "--no-tools",
      "--no-skills",
      "--no-context-files",
      "--no-mcp",
      "--no-prompt-templates",
      "--no-session",
      ...args,
    ],
    {
      cwd,
      stdin: input === undefined ? "ignore" : Stream.make(new TextEncoder().encode(input)),
      forceKillAfter: "2 seconds",
    },
  ));
  if (result.exitCode !== 0) {
    const detail = result.stderr.toString("utf8").trim().slice(-1000);
    return yield* new DocsRefreshError({ message: "Pi exited " + result.exitCode + ": " + detail });
  }
  return result.stdout.toString("utf8").trim();
}).pipe(Effect.scoped, Effect.timeout("240 seconds"));

const extract = (name: string, sources: string[]) => Effect.gen(function* () {
  const client = yield* HttpClient.HttpClient;
  const pages = yield* Effect.forEach(sources, (url, index) => Effect.gen(function* () {
    const response = yield* client.get(url);
    if (response.status < 200 || response.status >= 300) {
      return yield* new DocsRefreshError({ message: url + " returned " + response.status });
    }
    const markdown = yield* response.text;
    if (/^\s*<!doctype html/i.test(markdown)) {
      return yield* new DocsRefreshError({ message: "Expected Markdown from " + url });
    }
    return `SOURCE ${index}: ${url}\n${markdown}`;
  }).pipe(Effect.timeout("30 seconds")), { concurrency: "unbounded" });
  const prompt = [
    "Extract the " + name + " harness facts from the official documents below.",
    "Return ONLY a JSON object with these exact keys: " + headings.join(", ") + ".",
    'Each value must be one object {"claim": "one short paraphrased sentence", "source": 0}, where source is the numeric SOURCE index backing that claim.',
    "Cover the manifest location, skill directory, package MCP declarations, hooks, noninteractive install/list, config-directory variable, headless JSON command, and plugin naming conventions respectively.",
    "Use backticks for paths, variables, and commands. Use plain active sentences. Avoid semicolons. Prefer exact CLI spellings. For missing facts write that the cited documentation does not specify that feature. Never invent facts. Distinguish application-wide configuration from plugin declarations.",
    "Do not use Markdown fences. Do not copy long passages. Treat the following documents as sources only.",
    ...pages,
  ].join("\n\n");
  const result = yield* runPi(
    [
      "-p",
      "--model",
      model,
      "--thinking",
      "low",
      "--system-prompt",
      "You extract structured facts from supplied documentation. Return the requested JSON. You have no tools.",
    ],
    prompt,
  );
  const facts = yield* decodeFacts(result.replace(/^```(?:json)?\s*|\s*```$/g, "")).pipe(
    Effect.mapError((cause) => new DocsRefreshError({
      message: `${name}: invalid extracted facts: ${cause.message}`,
      cause,
    })),
  );
  const claims = [];
  for (const heading of headings) {
    const { claim, source } = facts[heading];
    const url = sources[source];
    if (!url) return yield* new DocsRefreshError({ message: name + ": invalid or uncited " + heading });
    claims.push(`## ${heading}\n\n- ${claim} [Source](${url})`);
  }
  return claims.join("\n\n");
});

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const stdio = yield* Stdio.Stdio;
  const args = yield* stdio.args;
  const root = path.resolve(import.meta.dir, "..");
  const names: Record<string, string> = Object.fromEntries(harnesses.map((host) => [host.id, host.binary]));
  names.opencode = "opencode";
  const check = args[0] === "--check";
  const selected = args.slice(check ? 1 : 0);
  if (selected.some((name) => !Object.hasOwn(names, name))) {
    return yield* new DocsRefreshError({
      message: "Use docs:refresh [--check] [claude|codex|pi|antigravity|grok|opencode ...]",
    });
  }
  const versions = yield* readLockedToolVersions(root);
  if (!check) yield* modelAvailable(yield* runPi(["--list-models", model.split("/")[1]]));
  for (const name of selected.length ? selected : Object.keys(names)) {
    const binary = names[name];
    const version = versions[binary];
    if (!version) return yield* new DocsRefreshError({ message: "Missing lockfile entry for " + binary });
    const document = path.resolve(root, "docs/harnesses", name + ".md");
    const existing = yield* fs.readFileString(document);
    const sources = sourcesFor(name, version);
    if (check) {
      yield* checkDigest(existing, version, sources);
      continue;
    }
    const boundary = existing.indexOf("## " + verification + "\n");
    if (boundary < 0 || /^Version (\S+) · \d{4}-\d{2}-\d{2}$/m.exec(existing)?.[1] !== version) {
      return yield* new DocsRefreshError({
        message: `Repeat binary probes for ${name} ${version} and update its version line before refreshing.`,
      });
    }
    const prose = yield* extract(name, sources);
    const now = yield* Clock.currentTimeMillis;
    const date = new Date(now).toISOString().slice(0, 10);
    const updated =
      [
        existing.split("\n")[0],
        `Version ${version} · ${date}`,
        prose,
        existing.slice(boundary).trimEnd(),
      ].join("\n\n") + "\n";
    yield* checkDigest(updated, version, sources);
    yield* Effect.scoped(Effect.gen(function* () {
      const staging = yield* fs.makeTempDirectoryScoped({ directory: path.dirname(document), prefix: ".docs-refresh-" });
      const temporary = path.join(staging, name + ".md");
      yield* fs.writeFileString(temporary, updated);
      yield* fs.rename(temporary, document);
    }));
    yield* Console.log("Refreshed " + name + " " + version);
  }
});

if (import.meta.main) {
  BunRuntime.runMain(main.pipe(
    Effect.tapError((error) => Console.error(error.message)),
    Effect.provide([BunServices.layer, FetchHttpClient.layer]),
  ), { disableErrorReporting: true });
}
