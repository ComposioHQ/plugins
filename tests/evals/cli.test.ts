import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, test } from "bun:test";
import { ConfigProvider, Effect, FileSystem, Path, Schema } from "effect";
import { ChildProcess } from "effect/process";
import { claude } from "../../src/harness/claude";
import { codex } from "../../src/harness/codex";
import { capture } from "../../src/process";
import { runCell } from "../../evals/run";
import { readLockedToolVersions } from "../../src/harness/tool-versions";

const task = { id: "test", prompt: "unused", shouldTrigger: true };

test("an unavailable credential blocks the cell before harness installation", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const outcome = yield* runCell({ ...claude, credentials: ["UNWIRED_EVAL_TEST_KEY"] }, "missing", "cli", task);

      expect(outcome).toEqual({
        status: "blocked",
        reason: "missing-credential UNWIRED_EVAL_TEST_KEY",
      });
    }).pipe(Effect.provide(BunServices.layer), Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({})))),
  ));

test("Codex prefers OPENAI_API_KEY and accepts CODEX_API_KEY as fallback", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const missing = yield* runCell({ ...codex, binary: "missing-codex-eval-fixture" }, "unused", "cli", task).pipe(
        Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ PATH: "/usr/bin:/bin" }))),
      );

      expect(missing).toEqual({ status: "blocked", reason: "missing-credential OPENAI_API_KEY" });

      for (const env of [
        { OPENAI_API_KEY: "fixture-key", PATH: "/usr/bin:/bin" },
        { CODEX_API_KEY: "fixture-key", PATH: "/usr/bin:/bin" },
      ]) {
        const outcome = yield* runCell({ ...codex, binary: "missing-codex-eval-fixture" }, "unused", "cli", task).pipe(
          Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))),
        );

        expect(outcome).toEqual({ status: "blocked", reason: "host-not-installed" });
      }
    }).pipe(Effect.provide(BunServices.layer)),
  ));

test("the eval CLI lists without a run, requires a selector, and rejects unknown flags", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const run = (...args: string[]) => capture(ChildProcess.make(process.execPath, ["evals/cli.ts", ...args]));

      const listed = yield* run("--list");

      expect<number>(listed.exitCode).toBe(0);
      expect(listed.stdout.toString().trim().split("\n")).toEqual([
        "composio/triggers",
        "composio/phase-3-smoke",
        "composio/phase-3-benchmark",
        "composio/paid-web-search",
      ]);
      expect<number>((yield* run()).exitCode).toBe(2);
      expect<number>((yield* run("--unknown")).exitCode).toBe(2);
    }).pipe(Effect.provide(BunServices.layer)),
  ));

test("the eval CLI rejects invalid environment and model selections before a run", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      for (const [args, message] of [
        [["--env", "shell"], "--env must be cli or no-cli"],
        [["--model", "sonnet"], "--model requires --harness claude or codex"],
        [["--harness", "pi", "--model", "sonnet"], "--model requires --harness claude or codex"],
        [["--harness", "claude", "--model", " "], "--model must be non-empty"],
      ] as const) {
        const result = yield* capture(
          ChildProcess.make(process.execPath, ["evals/cli.ts", "--id", "composio/phase-3-smoke", ...args]),
        );

        expect<number>(result.exitCode).toBe(2);
        expect(result.stdout.toString()).toBe("");
        expect(result.stderr.toString()).toContain(message);
      }
    }).pipe(Effect.provide(BunServices.layer)),
  ));

test("Claude and Codex pass a model override without changing the default args", () => {
  for (const host of [claude, codex]) {
    const defaults = host.headlessArgs(task.prompt);
    const overridden = [...host.headlessArgs(task.prompt, "fixture-model")];
    const modelIndex = overridden.indexOf("--model");

    expect(defaults).not.toContain("--model");
    expect(modelIndex).toBeGreaterThanOrEqual(0);
    expect(overridden.splice(modelIndex, 2)).toEqual(["--model", "fixture-model"]);
    expect(overridden).toEqual([...defaults]);
  }
});

const ReadReport = Schema.fromJsonString(
  Schema.Struct({
    model: Schema.String,
    rows: Schema.Array(
      Schema.Struct({
        environment: Schema.String,
        task: Schema.String,
        arm: Schema.String,
        shouldTrigger: Schema.Boolean,
        status: Schema.String,
      }),
    ),
  }),
);

test("the selected environment and model reach the headless process and saved report", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tmp = yield* fs.makeTempDirectoryScoped({ prefix: "phase-3-eval-cli-" });
      const { claude: version } = yield* readLockedToolVersions(path.resolve("."), ["claude"]);

      yield* fs.writeFileString(
        path.join(tmp, "claude"),
        `#!/bin/sh
set -eu
case "$1" in
  --version) printf '%s\\n' '${version}' ;;
  plugin) printf '%s\\n' 'Skills (1) composio' ;;
  -p)
    test "$6" = --model
    if [ "$7" = incomplete-model ]; then
      printf '%s\\n' '{"type":"system","subtype":"init"}'
      exit 0
    fi
    test "$7" = fixture-model
    if command -v composio >/dev/null 2>&1; then
      composio search fixture >/dev/null
    else
      printf '%s\\n' \
        '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"s","name":"Skill","input":{"skill":"composio"}}]}}' \
        '{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"s"}]}}' \
        '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"mcp__composio__search"}]}}'
    fi
    printf '%s\\n' '{"type":"result","is_error":false}'
    ;;
  *) exit 1 ;;
esac
`,
        { mode: 0o755 },
      );

      for (const environment of ["cli", "no-cli"]) {
        const result = yield* capture(
          ChildProcess.make(
            process.execPath,
            [
              "evals/cli.ts",
              "--id",
              "composio/triggers",
              "--harness",
              "claude",
              "--env",
              environment,
              "--model",
              "fixture-model",
              "--repeats",
              "1",
            ],
            { env: { PATH: `${tmp}:/usr/bin:/bin`, TMPDIR: tmp, ANTHROPIC_API_KEY: "fixture-key" } },
          ),
        );
        const stdout = result.stdout.toString();
        const reportPath = stdout.match(/^2 cells selected\. Report (.+)$/m)?.[1];

        expect(result.stderr.toString()).toBe("");
        expect<number>(result.exitCode).toBe(0);
        expect(reportPath).toBeDefined();

        const report = yield* Schema.decodeUnknownEffect(ReadReport)(yield* fs.readFileString(reportPath ?? ""));

        expect(report.model).toBe("fixture-model");
        expect(report.rows).toEqual(
          ["ref", "working"].map((arm) => ({
            arm,
            environment,
            task: "github-latest-issue",
            shouldTrigger: true,
            status: "passed",
          })),
        );
      }

      const outcome = yield* runCell(claude, ".", "no-cli", { ...task, shouldTrigger: false }, "incomplete-model").pipe(
        Effect.provide(
          ConfigProvider.layer(
            ConfigProvider.fromUnknown({
              PATH: `${tmp}:/usr/bin:/bin`,
              ANTHROPIC_API_KEY: "fixture-key",
            }),
          ),
        ),
      );

      expect(outcome).toEqual({ status: "failed", reason: "incomplete-host-turn" });
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));
