import { spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import type { Cell } from "./cell";
import { marketplace, plugin, type Harness } from "./registry";

export type InstallResult =
  | { status: "passed"; binary: string }
  | { status: "blocked" | "failed"; reason: string; detail?: string };

const qualified = plugin + "@" + marketplace;
const lock = Bun.TOML.parse(readFileSync(new URL("../../mise.lock", import.meta.url), "utf8"));
const pins = (lock as { tools: Record<string, { version: string }[]> }).tools;

function run(binary: string, args: string[], cell: Cell, input?: string) {
  const result = spawnSync(binary, args, {
    cwd: cell.cwd, env: cell.env, input, encoding: "utf8", timeout: 45_000,
    stdio: ["pipe", "pipe", "pipe"], maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || result.stdout.trim() || "Process exited " + result.status);
  return result.stdout;
}

// The server stops processing pending requests at EOF. Keep stdin open until it replies.
async function codexSkills(binary: string, args: string[], cell: Cell): Promise<string[]> {
  const server = spawn(binary, args, { cwd: cell.cwd, env: cell.env, stdio: ["pipe", "pipe", "pipe"] });
  const lines = createInterface({input: server.stdout});
  server.stderr.resume();
  server.stdin.on("error", () => server.kill());
  const exited = new Promise<void>((finish, fail) => {
    server.once("close", () => finish());
    server.once("error", fail);
  });
  // A disappearing executable reports through the child error as well as stdout EOF.
  exited.catch(() => {});
  const timer = setTimeout(() => server.kill("SIGKILL"), 25_000);
  const send = (message: object) => server.stdin.write(JSON.stringify(message) + "\n");
  try {
    send({ id: 1, method: "initialize", params: { clientInfo: { name: "plugin-check", version: "1" }, capabilities: { experimentalApi: true } } });
    for await (const line of lines) {
      const response = JSON.parse(line);
      if (response.error) throw new Error(JSON.stringify(response.error));
      if (response.id === 1) {
        send({method: "initialized"});
        send({id: 2, method: "skills/list", params: {cwds: [cell.cwd], forceReload: true}});
      }
      if (response.id === 2) {
        const listing = response.result.data[0];
        if (listing.errors.length) throw new Error(JSON.stringify(listing.errors));
        return listing.skills.filter((skill: { enabled: boolean; pluginId: string }) => skill.enabled && skill.pluginId === qualified)
          .map((skill: { name: string }) => skill.name);
      }
    }
    throw new Error("Codex closed before returning the skill listing");
  } finally {
    lines.close();
    server.stdin.end();
    server.kill();
    await exited;
    clearTimeout(timer);
  }
}

function listedNames(host: Harness, listing: string): string[] {
  switch (host.id) {
    case "claude": {
      const inventory = listing.match(/^[ \t]*Skills \(\d+\)[ \t]*([^\n]*)$/m);
      return inventory ? inventory[1].trim().split(/[,\s]+/) : [];
    }
    case "pi": {
      const response = listing.trim().split("\n").map(line => JSON.parse(line)).find(item => item.id === "probe" && item.success);
      return response?.data.commands.filter((cmd: { source: string; sourceInfo?: {origin?: string} }) => cmd.source === "skill" && cmd.sourceInfo?.origin === "package")
        .map((cmd: { name: string }) => cmd.name) ?? [];
    }
    case "antigravity":
      return JSON.parse(listing).filter((p: { name: string; enabled: boolean }) => p.enabled && p.name === plugin)
        .flatMap((p: { skills: string[] }) => p.skills);
    case "grok":
      return JSON.parse(listing).skills.filter((s: {source: {type: string; plugin_name?: string}}) => s.source.type === "plugin" && s.source.plugin_name === plugin)
        .map((s: {name: string}) => s.name);
    case "codex": throw new Error("Codex lists skills through its app server");
  }
}

export async function installAndList(host: Harness, source: string, cell: Cell, searchPath?: string): Promise<InstallResult> {
  let binary = Bun.which(host.binary, { PATH: searchPath ?? process.env.PATH });
  if (searchPath === undefined) {
    // Resolve mise shims before moving the child into its isolated working directory.
    const mise = Bun.which("mise");
    if (mise) {
      const resolved = spawnSync(mise, ["which", host.binary], { cwd: resolve(import.meta.dir, "../.."), encoding: "utf8", timeout: 5_000 });
      if (resolved.status === 0 && resolved.stdout.trim()) binary = resolved.stdout.trim();
    }
  }
  if (!binary) return {status: "blocked", reason: "host-not-installed", detail: host.binary};
  try {
    const reported = run(binary, ["--version"], cell).trim();
    const expected = pins[host.binary][0].version;
    if (reported.match(/\b\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\b/)?.[0] !== expected)
      return {status: "blocked", reason: "host-version-mismatch", detail: "expected " + expected + ", got " + reported};
    for (const args of host.install(resolve(source))) run(binary, args, cell);
    let listing: string;
    let names: string[];
    if (host.id === "codex") {
      names = await codexSkills(binary, host.list, cell);
      listing = JSON.stringify(names);
    } else {
      const input = host.id === "pi" ? '{"id":"probe","type":"get_commands"}\n' : undefined;
      listing = run(binary, host.list, cell, input);
      names = listedNames(host, listing);
    }
    const wanted = host.id === "codex" ? plugin + ":" + plugin : host.id === "pi" ? "skill:" + plugin : plugin;
    if (names.filter(name => name === wanted).length !== 1)
      return {status: "failed", reason: "skill-count-mismatch", detail: listing.trim()};
    return {status: "passed", binary};
  } catch (error) {
    return {status: "failed", reason: "install-or-list-failed", detail: String(error)};
  }
}
