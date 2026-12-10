import { Config, Effect, FileSystem, Option, Redacted } from "effect";
import { ChildProcess } from "effect/process";
import { createCell } from "../src/harness/cell";
import { installAndList } from "../src/harness/install";
import type { Harness } from "../src/harness/registry";
import { EvalCaseFailed, HarnessUnavailable } from "./errors";
import { grade, type Environment } from "./grade";
import { gradePaidWebSearch } from "./grade-paid-web-search";
import { capture } from "../src/process";
import paidWebSearch from "./scenarios/paid-web-search.json";
import { installShim } from "./shim";
import { events, object } from "./streams/events";

export type Outcome =
  | { status: "blocked" | "failed"; reason: string }
  | { status: "passed"; reason?: never };

export function hasAuthenticationError(stderr: string, stdout: string): boolean {
  const auth =
    /\b(?:401|unauthorized|not logged in|login required|authentication (?:failed|required)|invalid (?:api[ _-]?key|token)|please (?:sign in|log in))\b/i;
  if (auth.test(stderr)) return true;
  for (const event of events(stdout)) {
    const error =
      event.type === "error" || event.type === "turn.failed"
        ? (object(event.error).message ?? event.message ?? event.error)
        : event.is_error === true
          ? event.result
          : event.event === "result"
            ? object(event.result).error
            : undefined;
    if (typeof error === "string" && auth.test(error)) return true;
  }
  return false;
}

const readCredential = (name: string) => Config.Redacted(name).pipe(
  Config.option,
  Config.map(Option.filter((key) => Redacted.value(key) !== "")),
);

export const runCell = (
  host: Harness,
  source: string,
  environment: Environment,
  prompt: string,
) => Effect.scoped(Effect.gen(function* () {
  const key = yield* readCredential(host.credential);
  const credential = Option.isNone(key) && host.id === "codex" ? yield* readCredential("OPENAI_API_KEY") : key;
  if (Option.isNone(credential))
    return yield* new HarnessUnavailable({ message: "missing-credential " + host.credential });

  const fs = yield* FileSystem.FileSystem;
  const cell = yield* createCell(host);
  const installed = yield* installAndList(host, source, cell);
  if (installed.status !== "passed")
    return yield* new HarnessUnavailable({
      message: (installed.status === "failed" ? "condition-not-established " : "") + installed.reason,
    });
  const log = environment === "cli" ? yield* installShim(cell) : undefined;
  const result = yield* capture(ChildProcess.make(installed.binary, host.headless(prompt), {
    cwd: cell.cwd,
    env: { ...cell.env, [host.credential]: credential.value },
    stdin: "ignore",
    killSignal: "SIGKILL",
    forceKillAfter: "1 second",
  }), 16 * 1024 * 1024).pipe(
    Effect.timeout("120 seconds"),
    Effect.catchTags({
      TimeoutError: (cause) => Effect.fail(new EvalCaseFailed({ message: "timeout", cause })),
      PlatformError: (cause) => Effect.fail(new EvalCaseFailed({ message: "host-process-error", cause })),
      ProcessOutputLimitExceeded: (cause) => Effect.fail(new EvalCaseFailed({ message: "host-process-error", cause })),
    }),
  );
  const invoked = log === undefined ? false : yield* fs.exists(log);
  const output = result.stdout.toString();
  if (result.exitCode !== 0) {
    if (!invoked && hasAuthenticationError(result.stderr.toString(), output))
      return yield* new HarnessUnavailable({ message: "host-authentication " + host.credential });
    return yield* new EvalCaseFailed({ message: "host-exit " + result.exitCode });
  }
  yield* grade(host.id, environment, output, invoked);
})).pipe(
  Effect.as<Outcome>({ status: "passed" }),
  Effect.catchTags({
    HarnessUnavailable: (error) => Effect.succeed<Outcome>({ status: "blocked", reason: error.message }),
    EvalCaseFailed: (error) => Effect.succeed<Outcome>({ status: "failed", reason: error.message }),
  }),
);

export const runPaidWebSearch = Effect.gen(function* () {
  const result = yield* capture(ChildProcess.make("composio", ["search", paidWebSearch.query, "--json"], {
    stdin: "ignore",
    forceKillAfter: "1 second",
  }), 1024 * 1024).pipe(Effect.timeout("60 seconds"));
  if (result.exitCode !== 0) return yield* new EvalCaseFailed({ message: result.stderr.toString().trim() || "composio search failed" });
  return yield* gradePaidWebSearch(result.stdout.toString());
});
