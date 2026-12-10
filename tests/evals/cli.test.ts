import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, test } from "bun:test";
import { ConfigProvider, Effect } from "effect";
import { ChildProcess } from "effect/process";
import { claude } from "../../src/harness/claude";
import { codex } from "../../src/harness/codex";
import { capture } from "../../src/process";
import { runCell } from "../../evals/run";

test("an unavailable credential blocks the cell before harness installation", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const outcome = yield* runCell({ ...claude, credentials: ["UNWIRED_EVAL_TEST_KEY"] }, "missing", "cli", "unused");

      expect(outcome).toEqual({
        status: "blocked",
        reason: "missing-credential UNWIRED_EVAL_TEST_KEY",
      });
    }).pipe(Effect.provide(BunServices.layer), Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({})))),
  ));

test("Codex accepts the fallback key when the primary credential is absent", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const outcome = yield* runCell({ ...codex, binary: "missing-codex-eval-fixture" }, "unused", "cli", "unused");

      expect(outcome).toEqual({ status: "blocked", reason: "host-not-installed" });
    }).pipe(
      Effect.provide(BunServices.layer),
      Effect.provide(
        ConfigProvider.layer(
          ConfigProvider.fromUnknown({
            OPENAI_API_KEY: "fixture-key",
            PATH: "/usr/bin:/bin",
          }),
        ),
      ),
    ),
  ));

test("the eval CLI lists without a run, requires a selector, and rejects unknown flags", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const run = (...args: string[]) => capture(ChildProcess.make(process.execPath, ["evals/cli.ts", ...args]));

      const listed = yield* run("--list");

      expect<number>(listed.exitCode).toBe(0);
      expect(listed.stdout.toString().trim()).toBe("composio/triggers\ncomposio/paid-web-search");
      expect<number>((yield* run()).exitCode).toBe(2);
      expect<number>((yield* run("--unknown")).exitCode).toBe(2);
    }).pipe(Effect.provide(BunServices.layer)),
  ));
