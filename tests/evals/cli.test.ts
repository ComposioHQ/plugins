import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, layer } from "@voila.dev/effect-bun-test";
import { ConfigProvider, Effect, FileSystem, Path, Schema } from "effect";
import { ChildProcess } from "effect/process";
import { claude } from "../../src/harness/claude";
import { codex } from "../../src/harness/codex";
import { capture } from "../../src/process";
import { runCell } from "../../evals/run";
import { readLockedToolVersions } from "../../src/harness/tool-versions";

const task = { id: "test", prompt: "unused", shouldTrigger: true };

layer(BunServices.layer, { excludeTestServices: true })((it) => {
  it.effect(
    "an unavailable credential blocks the cell before harness installation",
    Effect.fnUntraced(
      function* () {
        const outcome = yield* runCell({ ...claude, credentials: ["UNWIRED_EVAL_TEST_KEY"] }, "missing", "cli", task);

        expect(outcome).toEqual({
          status: "blocked",
          reason: "missing-credential UNWIRED_EVAL_TEST_KEY",
        });
      },
      Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({}))),
    ),
  );

  it.effect.each([
    { name: "no credential", env: {}, reason: "missing-credential OPENAI_API_KEY" },
    { name: "OPENAI_API_KEY", env: { OPENAI_API_KEY: "fixture-key" }, reason: "host-not-installed" },
    { name: "CODEX_API_KEY fallback", env: { CODEX_API_KEY: "fixture-key" }, reason: "host-not-installed" },
  ])(
    "Codex handles $name",
    Effect.fnUntraced(function* ({ env, reason }) {
      const config = ConfigProvider.fromUnknown({ ...env, PATH: "/usr/bin:/bin" });
      const outcome = yield* runCell({ ...codex, binary: "missing-codex-eval-fixture" }, "unused", "cli", task).pipe(
        Effect.provide(ConfigProvider.layer(config)),
      );

      expect(outcome).toEqual({ status: "blocked", reason });
    }),
  );

  it.effect(
    "the eval CLI lists without a run, requires a selector, and rejects unknown flags",
    Effect.fnUntraced(function* () {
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
    }),
  );

  it.effect.each([
    { name: "unknown environment", args: ["--env", "shell"], message: "env" },
    {
      name: "model without a harness",
      args: ["--model", "sonnet"],
      message: "--model requires --harness claude or codex",
    },
    {
      name: "model with an unsupported harness",
      args: ["--harness", "pi", "--model", "sonnet"],
      message: "--model requires --harness claude or codex",
    },
    { name: "blank model", args: ["--harness", "claude", "--model", " "], message: "model" },
  ])(
    "the eval CLI rejects $name before a run",
    Effect.fnUntraced(function* ({ args, message }) {
      const result = yield* capture(
        ChildProcess.make(process.execPath, ["evals/cli.ts", "--id", "composio/phase-3-smoke", ...args]),
      );

      expect<number>(result.exitCode).toBe(2);
      expect(result.stdout.toString()).not.toContain("cells selected");
      expect(result.stderr.toString()).toContain(message);
    }),
  );

  it.each([claude, codex])("$id passes a model override without changing the default args", (host) => {
    const defaults = host.headlessArgs(task.prompt);
    const overridden = [...host.headlessArgs(task.prompt, "fixture-model")];
    const modelIndex = overridden.indexOf("--model");

    expect(defaults).not.toContain("--model");
    expect(modelIndex).toBeGreaterThanOrEqual(0);
    expect(overridden.splice(modelIndex, 2)).toEqual(["--model", "fixture-model"]);
    expect(overridden).toEqual([...defaults]);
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

  it.effect(
    "the selected environment and model reach the headless process and saved report",
    Effect.fnUntraced(function* () {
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

      yield* Effect.forEach(
        ["cli", "no-cli"],
        Effect.fnUntraced(function* (environment) {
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
        }),
        { discard: true },
      );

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
    }),
  );
});
