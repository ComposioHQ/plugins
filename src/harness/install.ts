import { Config, Effect, Option, Path, Stream } from "effect";
import { ChildProcess } from "effect/process";
import { capture } from "../process";
import type { Cell } from "./cell";
import { HarnessInstallError, type Harness } from "./harness";
import { readLockedToolVersions } from "./tool-versions";

export type InstallResult =
  | { status: "passed"; binary: string }
  | { status: "blocked" | "failed"; reason: string; detail?: string };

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

    const runHost = (args: readonly string[], input?: string) =>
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

    for (const args of host.installCommands(path.resolve(source))) yield* runHost(args);
    const listing = yield* host.listSkills({ binary, cell, run: runHost });
    if (listing.names.filter((name) => host.isInstalledSkill(name)).length !== 1) {
      return { status: "failed", reason: "skill-count-mismatch", detail: listing.detail.trim() } satisfies InstallResult;
    }
    return { status: "passed", binary } satisfies InstallResult;
  }).pipe(Effect.catch((error) => Effect.succeed<InstallResult>({
    status: "failed",
    reason: "install-or-list-failed",
    detail: String(error),
  })));
