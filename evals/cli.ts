import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { harnesses } from "../src/harness/registry";
import { validName } from "../src/authoring/new-skill";
import { applyVariant, extract, hashTree } from "./extract";
import { summarize, type Environment } from "./grade";
import { runCell, type Outcome } from "./run";
import { scenario } from "./scenarios/composio-triggers";
import { paidWebSearch, runPaidWebSearch } from "./scenarios/paid-web-search";

interface Arm {
  name: string;
  path: string;
  hash?: string;
  blocker?: string;
}
interface Row extends Outcome {
  host: string;
  arm: string;
  environment: Environment;
  repeat: number;
}

async function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      id: { type: "string" },
      list: { type: "boolean" },
      ref: { type: "string", default: "HEAD" },
      variant: { type: "string" },
      harness: { type: "string" },
      repeats: { type: "string", default: "3" },
    },
  });
  if (values.list) {
    console.log([scenario.id, paidWebSearch.id].join("\n"));
    return 0;
  }
  if (values.id === paidWebSearch.id) return runPaidWebSearch();
  if (values.id !== scenario.id)
    throw Error("Use --list to choose an eval, then pass --id <id>");
  const selected = harnesses.filter(
    (h) => !values.harness || h.id === values.harness,
  );
  if (!selected.length)
    throw Error("Unknown or deferred harness: " + values.harness);
  const repeats = Number(values.repeats);
  if (!Number.isSafeInteger(repeats) || repeats < 1)
    throw Error("--repeats must be a positive integer");
  const root = resolve(import.meta.dir, "..");
  let variant;
  if (values.variant !== undefined) {
    if (!validName(values.variant)) throw Error("Invalid variant name");
    variant = JSON.parse(
      readFileSync(
        join(
          import.meta.dir,
          "scenarios/composio-triggers/variants",
          values.variant + ".json",
        ),
        "utf8",
      ),
    );
  }
  const run = mkdtempSync(join(tmpdir(), "composio-eval-"));
  const copies = join(run, "snapshots");
  mkdirSync(copies);
  try {
    const working: Arm = { name: "working", path: join(copies, "working") };
    extract(root, working.path);
    working.hash = hashTree(working.path);
    const ref: Arm = { name: "ref", path: join(copies, "ref") };
    try {
      extract(root, ref.path, values.ref);
      ref.hash = hashTree(ref.path);
    } catch (error) {
      ref.blocker = "arm-install-failed";
      console.error(
        "Reference " + values.ref + " could not be packaged: " + String(error),
      );
    }
    const arms = [ref, working];
    if (variant) {
      const arm: Arm = {
        name: "variant/" + values.variant,
        path: join(copies, "variant"),
      };
      cpSync(working.path, arm.path, { recursive: true });
      applyVariant(arm.path, variant);
      arm.hash = hashTree(arm.path);
      arms.push(arm);
    }
    const rows: Row[] = [];
    const report = join(run, "report.json");
    const save = () =>
      writeFileSync(
        report,
        JSON.stringify(
          {
            scenario: scenario.id,
            ref: values.ref,
            repeats,
            arms: arms.map(({ path, ...arm }) => arm),
            rows,
          },
          null,
          2,
        ) + "\n",
      );
    console.log(
      `${selected.length * arms.length * 2 * repeats} cells selected. Report ${report}`,
    );
    for (const host of selected) {
      for (const environment of ["cli", "no-cli"] as const) {
        for (let repeat = 1; repeat <= repeats; repeat++) {
          for (const arm of arms) {
            const outcome: Outcome = arm.blocker
              ? { status: "blocked", reason: arm.blocker }
              : await runCell(host, arm.path, environment, scenario.prompt);
            rows.push({
              host: host.id,
              environment,
              arm: arm.name,
              repeat,
              ...outcome,
            });
            save();
            console.log(
              [
                host.id,
                environment,
                arm.name,
                repeat,
                outcome.status,
                outcome.reason,
              ]
                .filter(Boolean)
                .join(" "),
            );
          }
        }
        console.log(
          host.id,
          environment,
          summarize(
            arms.map((arm) => {
              const matching = rows.filter(
                (r) =>
                  r.host === host.id &&
                  r.environment === environment &&
                  r.arm === arm.name,
              );
              return {
                arm: arm.name,
                hash: arm.hash,
                passed: matching.filter((r) => r.status === "passed").length,
                completed: matching.filter((r) => r.status !== "blocked")
                  .length,
              };
            }),
          ),
        );
      }
    }
    if (!rows.some((r) => r.status !== "blocked")) return 2;
    return rows.some((r) => r.status === "failed") ? 1 : 0;
  } finally {
    rmSync(copies, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(String(error));
    process.exitCode = 2;
  }
}
