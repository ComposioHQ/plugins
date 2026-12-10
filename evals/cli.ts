import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Console, Effect, FileSystem, Option, Path, Result, Schema, Stream } from "effect";
import { CliError, Command, Flag } from "effect/cli";
import pkg from "../package.json";
import type { Harness } from "../src/harness/harness";
import { harnesses } from "../src/harness/registry";
import { validName } from "../src/authoring/new-skill";
import { EvalUsageError } from "./errors";
import { applyNamedVariant, extract, hashTree } from "./extract";
import type { Environment } from "./grade";
import { reportComparison, reportOutcome, saveReport, type Arm, type Row } from "./report";
import { runCell, runPaidWebSearch } from "./run";
import { loadSuites, type EvalTask } from "./suites";
import paidWebSearch from "./scenarios/paid-web-search.json";

type Snapshot = { name: string } & (
  | { path: string; hash: string; blocker?: never }
  | { blocker: string; hash?: never }
);

interface EvalCellInput {
  readonly host: Harness;
  readonly environment: Environment;
  readonly task: EvalTask;
  readonly repeat: number;
  readonly arm: Snapshot;
  readonly model: string | undefined;
}

const snapshotReport = (snapshot: Snapshot): Arm =>
  snapshot.blocker === undefined
    ? { name: snapshot.name, hash: snapshot.hash }
    : { name: snapshot.name, blocker: snapshot.blocker };

const setExitCode = (code: number) =>
  Effect.sync(() => {
    process.exitCode = code;
  });

const planRuns = (tasks: ReadonlyArray<EvalTask>, repeats: number, arms: ReadonlyArray<Snapshot>) =>
  Stream.fromIterable(tasks).pipe(
    Stream.flatMap((task) => Stream.range(1, repeats).pipe(Stream.map((repeat) => ({ task, repeat })))),
    Stream.flatMap(({ task, repeat }) => Stream.fromIterable(arms).pipe(Stream.map((arm) => ({ task, repeat, arm })))),
  );

const executeCell = ({ host, environment, task, repeat, arm, model }: EvalCellInput) =>
  Effect.gen(function* () {
    const base = {
      task: task.id,
      shouldTrigger: task.shouldTrigger,
      host: host.id,
      environment,
      arm: arm.name,
      repeat,
    };

    if (arm.blocker !== undefined) return { ...base, status: "blocked", reason: arm.blocker } satisfies Row;

    const outcome = yield* runCell(host, arm.path, environment, task, model);

    return { ...base, ...outcome } satisfies Row;
  });

const evalCommand = Command.make(
  "eval",
  {
    id: Flag.String("id").pipe(Flag.withDescription("Eval suite ID to run"), Flag.optional),
    list: Flag.Boolean("list").pipe(Flag.withDescription("List available eval suite IDs"), Flag.withDefault(false)),
    ref: Flag.String("ref").pipe(Flag.withDescription("Git ref for the baseline arm"), Flag.withDefault("HEAD")),
    variant: Flag.String("variant").pipe(
      Flag.withDescription("Registered experiment or description variant"),
      Flag.withSchema(Schema.String.check(Schema.makeFilter(validName))),
      Flag.optional,
    ),
    harness: Flag.Literals(
      "harness",
      harnesses.map((host) => host.id),
    ).pipe(Flag.withDescription("Limit the run to one harness"), Flag.optional),
    env: Flag.Literals("env", ["cli", "no-cli"]).pipe(
      Flag.withDescription("Limit the run to cli or no-cli"),
      Flag.optional,
    ),
    model: Flag.String("model").pipe(
      Flag.withDescription("Model override for Claude or Codex"),
      Flag.withSchema(Schema.Trimmed.check(Schema.isMinLength(1))),
      Flag.optional,
    ),
    repeats: Flag.Int("repeats").pipe(
      Flag.withDescription("Override the suite's default repeat count"),
      Flag.withSchema(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
      Flag.optional,
    ),
  },
  (options) =>
    Effect.gen(function* () {
      const suites = yield* loadSuites;

      if (options.list) {
        yield* Console.log([...suites.map((suite) => suite.id), paidWebSearch.id].join("\n"));
        return;
      }

      const selectedId = Option.getOrUndefined(options.id);

      if (selectedId === paidWebSearch.id) {
        if (Option.isSome(options.env) || Option.isSome(options.model))
          return yield* new EvalUsageError({ message: "--env and --model apply only to trigger suites" });

        const report = yield* runPaidWebSearch;

        yield* Console.log(JSON.stringify({ id: paidWebSearch.id, query: paidWebSearch.query, ...report }, null, 2));
        yield* setExitCode(report.status === "passed" ? 0 : 1);
        return;
      }

      const suite = suites.find(({ id }) => id === selectedId);

      if (!suite) return yield* new EvalUsageError({ message: "Use --list to choose an eval, then pass --id <id>" });

      const harnessId = Option.getOrUndefined(options.harness);
      const selected = harnesses.filter((host) => harnessId === undefined || host.id === harnessId);
      const repeats = Option.getOrElse(options.repeats, () => suite.defaultRepeats);
      const environments = Option.match(options.env, {
        onNone: () => ["cli", "no-cli"] as const,
        onSome: (environment) => [environment] as const,
      });

      if (Option.isSome(options.model) && harnessId !== "claude" && harnessId !== "codex")
        return yield* new EvalUsageError({ message: "--model requires --harness claude or codex" });

      const model = Option.getOrUndefined(options.model);
      const variant = Option.getOrUndefined(options.variant);
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = path.resolve(import.meta.dir, "..");
      const run = yield* fs.makeTempDirectory({ prefix: "composio-eval-" });
      const copies = yield* fs.makeTempDirectoryScoped({ directory: run, prefix: "snapshots-" });
      const workingPath = path.join(copies, "working");

      yield* extract(root, workingPath);
      const workingHash = yield* hashTree(workingPath);
      const refPath = path.join(copies, "ref");
      const ref = yield* extract(root, refPath, options.ref).pipe(
        Effect.flatMap(() => hashTree(refPath)),
        Effect.result,
      );
      const arms: Snapshot[] = [];

      if (Result.isFailure(ref)) {
        yield* Console.error("Reference " + options.ref + " could not be packaged: " + String(ref.failure));
        arms.push({ name: "ref", blocker: "arm-install-failed" });
      } else {
        arms.push({ name: "ref", path: refPath, hash: ref.success });
      }

      arms.push({ name: "working", path: workingPath, hash: workingHash });

      if (variant !== undefined) {
        const overlay = path.join(copies, "variant");

        yield* fs.copy(workingPath, overlay);
        yield* applyNamedVariant(root, overlay, variant);
        const hash = yield* hashTree(overlay);

        arms.push({ name: "variant/" + variant, path: overlay, hash });
      }

      const rows: Row[] = [];
      const report = path.join(run, "report.json");
      const stagedReport = path.join(copies, "report.json");
      const descriptions = arms.map(snapshotReport);
      const groups = selected.flatMap((host) => environments.map((environment) => ({ host, environment })));
      const cells = groups.length * arms.length * suite.tasks.length * repeats;

      yield* Console.log(`${cells} cells selected. Report ${report}`);

      const recordRow = (row: Row) =>
        Effect.gen(function* () {
          rows.push(row);
          yield* saveReport(report, stagedReport, {
            scenario: suite.id,
            ref: options.ref,
            model,
            repeats,
            arms: descriptions,
            rows,
          });
          yield* reportOutcome(row);
        });

      yield* Effect.forEach(
        groups,
        ({ host, environment }) =>
          planRuns(suite.tasks, repeats, arms).pipe(
            Stream.runForEach((spec) =>
              executeCell({ host, environment, ...spec, model }).pipe(Effect.flatMap(recordRow)),
            ),
            Effect.andThen(reportComparison(host.id, environment, descriptions, rows)),
          ),
        { discard: true },
      );

      if (rows.every((row) => row.status === "blocked")) {
        yield* setExitCode(2);
        return;
      }

      if (rows.some((row) => row.status === "failed")) yield* setExitCode(1);
    }),
);

if (import.meta.main) {
  BunRuntime.runMain(
    Command.run(evalCommand, { version: pkg.version }).pipe(
      Effect.scoped,
      Effect.provide(BunServices.layer),
      Effect.catch((error) =>
        (CliError.isCliError(error) ? Effect.void : Console.error(String(error))).pipe(Effect.andThen(setExitCode(2))),
      ),
    ),
  );
}
