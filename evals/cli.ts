import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Console, Effect, FileSystem, Path, Result, Schema, Stdio } from "effect";
import { parseArgs } from "node:util";
import { harnesses } from "../src/harness/registry";
import { validName } from "../src/authoring/new-skill";
import { EvalUsageError } from "./errors";
import { applyNamedVariant, extract, hashTree } from "./extract";
import { reportComparison, reportOutcome, saveReport, type Arm, type Row } from "./report";
import { runCell, runPaidWebSearch, type Outcome } from "./run";
import { loadSuites } from "./suites";
import paidWebSearch from "./scenarios/paid-web-search.json";

const decodeEnvironment = Schema.decodeUnknownEffect(Schema.optional(Schema.Literals(["cli", "no-cli"])));
const decodeModel = Schema.decodeUnknownEffect(Schema.optional(Schema.Trimmed.check(Schema.isMinLength(1))));

type Snapshot = { name: string } & (
  | { path: string; hash: string; blocker?: never }
  | { blocker: string; hash?: never }
);
const snapshotReport = (snapshot: Snapshot): Arm =>
  snapshot.blocker === undefined
    ? { name: snapshot.name, hash: snapshot.hash }
    : { name: snapshot.name, blocker: snapshot.blocker };

const main = Effect.gen(function* () {
  const stdio = yield* Stdio.Stdio;
  const args = yield* stdio.args;
  const { values } = yield* Effect.try({
    try: () =>
      parseArgs({
        args,
        options: {
          id: { type: "string" },
          list: { type: "boolean" },
          ref: { type: "string", default: "HEAD" },
          variant: { type: "string" },
          harness: { type: "string" },
          env: { type: "string" },
          model: { type: "string" },
          repeats: { type: "string" },
        },
      }),
    catch: (cause) => new EvalUsageError({ message: String(cause), cause }),
  });
  const suites = yield* loadSuites;

  if (values.list) {
    yield* Console.log([...suites.map((suite) => suite.id), paidWebSearch.id].join("\n"));
    return 0;
  }

  if (values.id === paidWebSearch.id) {
    if (values.env !== undefined || values.model !== undefined)
      return yield* new EvalUsageError({ message: "--env and --model apply only to trigger suites" });

    const report = yield* runPaidWebSearch;

    yield* Console.log(JSON.stringify({ id: paidWebSearch.id, query: paidWebSearch.query, ...report }, null, 2));
    return report.status === "passed" ? 0 : 1;
  }

  const suite = suites.find(({ id }) => id === values.id);

  if (!suite) return yield* new EvalUsageError({ message: "Use --list to choose an eval, then pass --id <id>" });

  const selected = harnesses.filter((host) => values.harness === undefined || host.id === values.harness);

  if (!selected.length) return yield* new EvalUsageError({ message: "Unknown or deferred harness: " + values.harness });

  const repeats = Number(values.repeats ?? (suite.id === "composio/triggers" ? "3" : "1"));

  if (!Number.isSafeInteger(repeats) || repeats < 1)
    return yield* new EvalUsageError({ message: "--repeats must be a positive integer" });

  const environment = yield* decodeEnvironment(values.env).pipe(
    Effect.mapError((cause) => new EvalUsageError({ message: "--env must be cli or no-cli", cause })),
  );
  const environments = environment === undefined ? (["cli", "no-cli"] as const) : [environment];

  if (values.model !== undefined && values.harness !== "claude" && values.harness !== "codex")
    return yield* new EvalUsageError({ message: "--model requires --harness claude or codex" });

  const model = yield* decodeModel(values.model).pipe(
    Effect.mapError((cause) => new EvalUsageError({ message: "--model must be non-empty", cause })),
  );

  if (values.variant !== undefined && !validName(values.variant))
    return yield* new EvalUsageError({ message: "Invalid variant name" });

  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.resolve(import.meta.dir, "..");
  const run = yield* fs.makeTempDirectory({ prefix: "composio-eval-" });
  const copies = yield* fs.makeTempDirectoryScoped({ directory: run, prefix: "snapshots-" });
  const workingPath = path.join(copies, "working");

  yield* extract(root, workingPath);
  const workingHash = yield* hashTree(workingPath);
  const refPath = path.join(copies, "ref");
  const ref = yield* extract(root, refPath, values.ref).pipe(
    Effect.flatMap(() => hashTree(refPath)),
    Effect.result,
  );
  const arms: Snapshot[] = [];

  if (Result.isFailure(ref)) {
    yield* Console.error("Reference " + values.ref + " could not be packaged: " + String(ref.failure));
    arms.push({ name: "ref", blocker: "arm-install-failed" });
  } else {
    arms.push({ name: "ref", path: refPath, hash: ref.success });
  }

  arms.push({ name: "working", path: workingPath, hash: workingHash });

  if (values.variant !== undefined) {
    const overlay = path.join(copies, "variant");

    yield* fs.copy(workingPath, overlay);
    yield* applyNamedVariant(root, overlay, values.variant);
    const hash = yield* hashTree(overlay);

    arms.push({ name: "variant/" + values.variant, path: overlay, hash });
  }

  const rows: Row[] = [];
  const report = path.join(run, "report.json");
  const stagedReport = path.join(copies, "report.json");
  const descriptions = arms.map(snapshotReport);
  const cells = selected.length * arms.length * environments.length * suite.tasks.length * repeats;

  yield* Console.log(`${cells} cells selected. Report ${report}`);

  for (const host of selected) {
    for (const environment of environments) {
      for (const task of suite.tasks) {
        for (let repeat = 1; repeat <= repeats; repeat++) {
          for (const arm of arms) {
            let outcome: Outcome;

            if (arm.blocker !== undefined) {
              outcome = { status: "blocked", reason: arm.blocker };
            } else {
              outcome = yield* runCell(host, arm.path, environment, task, model);
            }

            const row: Row = {
              task: task.id,
              shouldTrigger: task.shouldTrigger,
              host: host.id,
              environment,
              arm: arm.name,
              repeat,
              ...outcome,
            };

            rows.push(row);
            yield* saveReport(report, stagedReport, {
              scenario: suite.id,
              ref: values.ref,
              model,
              repeats,
              arms: descriptions,
              rows,
            });
            yield* reportOutcome(row);
          }
        }
      }

      yield* reportComparison(host.id, environment, descriptions, rows);
    }
  }

  if (rows.some((row) => row.status === "failed")) return 1;

  if (rows.some((row) => row.status === "blocked")) return 2;

  return 0;
});

if (import.meta.main) {
  BunRuntime.runMain(
    main.pipe(
      Effect.scoped,
      Effect.provide(BunServices.layer),
      Effect.catch((error) => Console.error(String(error)).pipe(Effect.as(2))),
      Effect.tap((code) =>
        Effect.sync(() => {
          process.exitCode = code;
        }),
      ),
    ),
  );
}
