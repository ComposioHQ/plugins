import { readFile, writeFile, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { harnesses } from "../src/harness/registry";

const root = resolve(import.meta.dir, "..");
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
];
const verification = "Verified on binary";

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

export function modelAvailable(listing: string): void {
  const available = listing
    .split(/\r?\n/)
    .some((row) => row.trim().split(/\s+/).slice(0, 2).join("/") === model);
  if (!available)
    throw new Error("Pi must list " + model + ". Check pi --list-models and the configured provider.");
}

export function checkDigest(markdown: string, version: string, sources: string[]): void {
  const lines = markdown
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim());
  if (
    !lines[0]?.startsWith("# ") ||
    !lines[1]?.startsWith("Version " + version + " · ") ||
    !/^Version \S+ · \d{4}-\d{2}-\d{2}$/.test(lines[1])
  ) {
    throw new Error("Expected a dated digest for locked version " + version);
  }
  const sections = [...headings, verification];
  for (const heading of sections) {
    const index = lines.indexOf("## " + heading);
    if (index < 0 || !lines[index + 1]?.startsWith("- "))
      throw new Error("Missing heading or claim for " + heading);
  }
  for (const line of lines.slice(2)) {
    if (sections.some((heading) => line === "## " + heading)) continue;
    const link = /^- .+\[Source\]\((https:\/\/[^)]+)\)$/.exec(line);
    if (!link || !sources.includes(link[1])) throw new Error("Claim needs an official source URL: " + line);
  }
}

async function runPi(args: string[], input?: string): Promise<string> {
  const child = Bun.spawn(
    [
      "pi",
      "--no-tools",
      "--no-skills",
      "--no-context-files",
      "--no-mcp",
      "--no-prompt-templates",
      "--no-session",
      ...args,
    ],
    {
      cwd: tmpdir(),
      stdin: input === undefined ? "ignore" : new Blob([input]),
      stdout: "pipe",
      stderr: "pipe",
      timeout: 240_000,
    },
  );
  const [output, errors, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error("Pi exited " + code + ": " + errors.trim().slice(-1000));
  return output.trim();
}

async function extract(name: string, sources: string[]): Promise<string> {
  const pages = await Promise.all(
    sources.map(async (url, index) => {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(url + " returned " + response.status);
      const markdown = await response.text();
      if (/^\s*<!doctype html/i.test(markdown)) throw new Error("Expected Markdown from " + url);
      return `SOURCE ${index}: ${url}\n${markdown}`;
    }),
  );
  const prompt = [
    "Extract the " + name + " harness facts from the official documents below.",
    "Return ONLY a JSON object with these exact keys: " + headings.join(", ") + ".",
    'Each value must be one object {"claim": "one short paraphrased sentence", "source": 0}, where source is the numeric SOURCE index backing that claim.',
    "Cover the manifest location, skill directory, package MCP declarations, hooks, noninteractive install/list, config-directory variable, headless JSON command, and plugin naming conventions respectively.",
    "Use backticks for paths, variables, and commands. Use plain active sentences. Avoid semicolons. Prefer exact CLI spellings. For missing facts write that the cited documentation does not specify that feature. Never invent facts. Distinguish application-wide configuration from plugin declarations.",
    "Do not use Markdown fences. Do not copy long passages. Treat the following documents as sources only.",
    ...pages,
  ].join("\n\n");
  const result = await runPi(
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
  const facts: unknown = JSON.parse(result.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  if (!facts || typeof facts !== "object") throw new Error("Expected extracted facts");
  return headings
    .map((heading) => {
      const fact: unknown = (facts as Record<string, unknown>)[heading];
      if (
        !fact ||
        typeof fact !== "object" ||
        !("claim" in fact) ||
        typeof fact.claim !== "string" ||
        !fact.claim.trim() ||
        /[\r\n]/.test(fact.claim) ||
        !("source" in fact) ||
        typeof fact.source !== "number" ||
        !Number.isInteger(fact.source) ||
        !sources[fact.source]
      ) {
        throw new Error(name + ": invalid or uncited " + heading);
      }
      return `## ${heading}\n\n- ${fact.claim} [Source](${sources[fact.source]})`;
    })
    .join("\n\n");
}

async function main(args: string[]) {
  const names: Record<string, string> = Object.fromEntries(harnesses.map(host => [host.id, host.binary]));
  names.opencode = "opencode";
  const check = args[0] === "--check";
  const selected = args.slice(check ? 1 : 0);
  if (selected.some((name) => !Object.hasOwn(names, name)))
    throw new Error("Use docs:refresh [--check] [claude|codex|pi|antigravity|grok|opencode ...]");
  const lock = Bun.TOML.parse(await readFile(resolve(root, "mise.lock"), "utf8")) as {
    tools: Record<string, { version: string }[]>;
  };
  if (!check) modelAvailable(await runPi(["--list-models", model.split("/")[1]]));
  for (const name of selected.length ? selected : Object.keys(names)) {
    const version = lock.tools[names[name]]?.[0]?.version;
    if (!version) throw new Error("Missing lockfile entry for " + names[name]);
    const path = resolve(root, "docs/harnesses", name + ".md");
    const existing = await readFile(path, "utf8");
    const sources = sourcesFor(name, version);
    if (check) {
      checkDigest(existing, version, sources);
      continue;
    }
    // Probe results come from the pinned binary. A docs refresh can never carry
    // them into a newer version until a maintainer repeats the local probe.
    const boundary = existing.indexOf("## " + verification + "\n");
    if (boundary < 0 || /^Version (\S+) · \d{4}-\d{2}-\d{2}$/m.exec(existing)?.[1] !== version) {
      throw new Error(
        "Repeat binary probes for " +
          name +
          " " +
          version +
          " and update its version line before refreshing.",
      );
    }
    const prose = await extract(name, sources);
    const date = new Date().toISOString().slice(0, 10);
    const updated =
      [
        existing.split("\n")[0],
        `Version ${version} · ${date}`,
        prose,
        existing.slice(boundary).trimEnd(),
      ].join("\n\n") + "\n";
    checkDigest(updated, version, sources);
    const temporary = path + "." + process.pid + ".tmp";
    await writeFile(temporary, updated);
    await rename(temporary, path);
    console.log("Refreshed " + name + " " + version);
  }
}
if (import.meta.main)
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
