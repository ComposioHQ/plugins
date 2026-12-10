import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Console, Effect, FileSystem, Path, Result, Stdio } from "effect";
import { parseArgs } from "node:util";
import { harnesses } from "../src/harness/registry";
import { validName } from "../src/authoring/new-skill";
import { EvalUsageError } from "./errors";
import { applyVariant, decodeVariant, extract, hashTree } from "./extract";
import { reportComparison, reportOutcome, saveReport, type Arm, type Row } from "./report";
import { runCell, runPaidWebSearch, type Outcome } from "./run";
import scenario from "./scenarios/composio-triggers.json";
import paidWebSearch from "./scenarios/paid-web-search.json";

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
          repeats: { type: "string", default: "3" },
        },
      }),
    catch: (cause) => new EvalUsageError({ message: String(cause), cause }),
  });

  if (values.list) {
    yield* Console.log([scenario.id, paidWebSearch.id].join("\n"));
    return 0;
  }

  if (values.id === paidWebSearch.id) {
    const report = yield* runPaidWebSearch;

    yield* Console.log(JSON.stringify({ id: paidWebSearch.id, query: paidWebSearch.query, ...report }, null, 2));
    return report.status === "passed" ? 0 : 1;
  }

  if (values.id !== scenario.id)
    return yield* new EvalUsageError({ message: "Use --list to choose an eval, then pass --id <id>" });

  const selected = harnesses.filter((host) => !values.harness || host.id === values.harness);

  if (!selected.length) return yield* new EvalUsageError({ message: "Unknown or deferred harness: " + values.harness });

  const repeats = Number(values.repeats);

  if (!Number.isSafeInteger(repeats) || repeats < 1)
    return yield* new EvalUsageError({ message: "--repeats must be a positive integer" });

  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.resolve(import.meta.dir, "..");

  let variant;

  if (values.variant !== undefined) {
    if (!validName(values.variant)) return yield* new EvalUsageError({ message: "Invalid variant name" });

    const variantFile = path.join(import.meta.dir, "scenarios/composio-triggers/variants", values.variant + ".json");

    variant = yield* fs.readFileString(variantFile).pipe(
      Effect.flatMap(decodeVariant),
      Effect.mapError(
        (cause) => new EvalUsageError({ message: "Invalid skill description variant: " + variantFile, cause }),
      ),
    );
  }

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

  if (variant) {
    const overlay = path.join(copies, "variant");

    yield* fs.copy(workingPath, overlay);
    yield* applyVariant(overlay, variant);
    const hash = yield* hashTree(overlay);

    arms.push({ name: "variant/" + values.variant, path: overlay, hash });
  }

  const rows: Row[] = [];
  const report = path.join(run, "report.json");
  const stagedReport = path.join(copies, "report.json");
  const descriptions = arms.map(snapshotReport);

  yield* Console.log(`${selected.length * arms.length * 2 * repeats} cells selected. Report ${report}`);

  for (const host of selected) {
    for (const environment of ["cli", "no-cli"] as const) {
      for (let repeat = 1; repeat <= repeats; repeat++) {
        for (const arm of arms) {
          let outcome: Outcome;

          if (arm.blocker !== undefined) {
            outcome = { status: "blocked", reason: arm.blocker };
          } else {
            outcome = yield* runCell(host, arm.path, environment, scenario.prompt);
          }

          const row: Row = { host: host.id, environment, arm: arm.name, repeat, ...outcome };

          rows.push(row);
          yield* saveReport(report, stagedReport, {
            scenario: scenario.id,
            ref: values.ref,
            repeats,
            arms: descriptions,
            rows,
          });
          yield* reportOutcome(row);
        }
      }

      yield* reportComparison(host.id, environment, descriptions, rows);
    }
  }

  if (rows.every((row) => row.status === "blocked")) return 2;

  return rows.some((row) => row.status === "failed") ? 1 : 0;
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
