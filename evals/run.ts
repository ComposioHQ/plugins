import { Config, Effect, FileSystem, Option, Redacted } from "effect";
import { ChildProcess } from "effect/process";
import { createCell } from "../src/harness/cell";
import { installAndList } from "../src/harness/install";
import type { Harness } from "../src/harness/harness";
import { EvalCaseFailed, HarnessUnavailable } from "./errors";
import { grade, type Environment } from "./grade";
import { gradePaidWebSearch } from "./grade-paid-web-search";
import { capture } from "../src/process";
import paidWebSearch from "./scenarios/paid-web-search.json";
import { installShim } from "./shim";
import type { EvalTask } from "./suites";
import { events, object } from "../src/harness/transcript";

export type Outcome = { status: "blocked" | "failed"; reason: string } | { status: "passed"; reason?: never };

export function hasAuthenticationError(stderr: string, stdout: string): boolean {
  const auth =
    /\b(?:401|unauthorized|not logged in|login required|authentication (?:failed|required)|invalid (?:api[ _-]?key|token)|please (?:sign in|log in))\b/i;

  if (auth.test(stderr)) return true;

  for (const event of events(stdout)) {
    let error: unknown;

    if (event.type === "error" || event.type === "turn.failed") {
      error = object(event.error).message ?? event.message ?? event.error;
    } else if (event.is_error === true) {
      error = event.result;
    } else if (event.event === "result") {
      error = object(event.result).error;
    }

    if (typeof error === "string" && auth.test(error)) return true;
  }

  return false;
}

export function hasCompletedTurn(host: Harness["id"], stream: string): boolean {
  const transcript = events(stream);

  switch (host) {
    case "claude":
    case "grok":
      return transcript.some((event) => event.type === "result" && event.is_error === false);
    case "codex":
      return transcript.some((event) => event.type === "turn.completed");
    case "antigravity":
      return transcript.some((event) => event.event === "result" && object(event.result).status === "SUCCESS");
    case "pi": {
      let completed = false;

      for (const event of transcript) {
        if (event.type === "agent_end" && Array.isArray(event.messages)) {
          const last = object(event.messages.at(-1));

          completed = last.role === "assistant" && (last.stopReason === "stop" || last.stopReason === "length");
        }

        if (event.type === "agent_settled") return completed && event.aborted === false;
      }

      return false;
    }
  }
}

const readCredential = (names: readonly string[]) =>
  Effect.gen(function* () {
    for (const name of names) {
      const key = yield* Config.option(Config.Redacted(name));

      if (Option.isSome(key) && Redacted.value(key.value) !== "") return key;
    }

    return Option.none<Redacted.Redacted<string>>();
  });

export const runCell = (host: Harness, source: string, environment: Environment, task: EvalTask, model?: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      const [primaryCredential] = host.credentials;
      const credential = yield* readCredential(host.credentials);

      if (Option.isNone(credential))
        return yield* new HarnessUnavailable({ message: "missing-credential " + primaryCredential });

      const fs = yield* FileSystem.FileSystem;
      const cell = yield* createCell(host);
      const installed = yield* installAndList(host, source, cell);

      if (installed.status !== "passed")
        return yield* new HarnessUnavailable({
          message: (installed.status === "failed" ? "condition-not-established " : "") + installed.reason,
        });

      let log: string | undefined;

      if (environment === "cli") log = yield* installShim(cell);

      const result = yield* capture(
        ChildProcess.make(installed.binary, host.headlessArgs(task.prompt, model), {
          cwd: cell.cwd,
          env: { ...cell.env, [primaryCredential]: credential.value },
          stdin: "ignore",
          killSignal: "SIGKILL",
          forceKillAfter: "1 second",
        }),
        16 * 1024 * 1024,
      ).pipe(
        Effect.timeout("120 seconds"),
        Effect.catchTags({
          TimeoutError: (cause) => Effect.fail(new EvalCaseFailed({ message: "timeout", cause })),
          PlatformError: (cause) => Effect.fail(new EvalCaseFailed({ message: "host-process-error", cause })),
          ProcessOutputLimitExceeded: (cause) =>
            Effect.fail(new EvalCaseFailed({ message: "host-process-error", cause })),
        }),
      );

      let invoked = false;

      if (log !== undefined) invoked = yield* fs.exists(log);

      const output = result.stdout.toString();
      const completed = result.exitCode === 0 && hasCompletedTurn(host.id, output);

      if (!completed) {
        if (!invoked && hasAuthenticationError(result.stderr.toString(), output))
          return yield* new HarnessUnavailable({ message: "host-authentication " + primaryCredential });

        return yield* new EvalCaseFailed({
          message: result.exitCode === 0 ? "incomplete-host-turn" : "host-exit " + result.exitCode,
        });
      }

      yield* grade(host, environment, output, invoked, task.shouldTrigger);
    }),
  ).pipe(
    Effect.as<Outcome>({ status: "passed" }),
    Effect.catchTags({
      HarnessUnavailable: (error) => Effect.succeed<Outcome>({ status: "blocked", reason: error.message }),
      EvalCaseFailed: (error) => Effect.succeed<Outcome>({ status: "failed", reason: error.message }),
    }),
  );

export const runPaidWebSearch = Effect.gen(function* () {
  const result = yield* capture(
    ChildProcess.make("composio", ["search", paidWebSearch.query, "--json"], {
      stdin: "ignore",
      forceKillAfter: "1 second",
    }),
    1024 * 1024,
  ).pipe(Effect.timeout("60 seconds"));

  if (result.exitCode !== 0)
    return yield* new EvalCaseFailed({ message: result.stderr.toString().trim() || "composio search failed" });

  return yield* gradePaidWebSearch(result.stdout.toString());
});
