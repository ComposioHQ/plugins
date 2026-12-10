import { Console, Effect, FileSystem } from "effect";
import { summarize, type Environment } from "./grade";
import type { Outcome } from "./run";

export interface Arm {
  name: string;
  hash?: string;
  blocker?: string;
}

export type Row = Outcome & {
  host: string;
  arm: string;
  environment: Environment;
  repeat: number;
  task: string;
  shouldTrigger: boolean;
};

export const saveReport = (
  file: string,
  staged: string,
  data: {
    scenario: string;
    ref: string;
    model?: string;
    repeats: number;
    arms: ReadonlyArray<Arm>;
    rows: ReadonlyArray<Row>;
  },
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    yield* fs.writeFileString(staged, JSON.stringify(data, null, 2) + "\n");
    yield* fs.rename(staged, file);
  });

export const reportOutcome = (row: Row) =>
  Console.log(
    [row.host, row.environment, row.task, row.arm, row.repeat, row.status, row.reason].filter(Boolean).join(" "),
  );

export const reportComparison = (
  host: string,
  environment: Environment,
  arms: ReadonlyArray<Arm>,
  rows: ReadonlyArray<Row>,
) =>
  Effect.gen(function* () {
    const matching = rows.filter((row) => row.host === host && row.environment === environment);

    for (const shouldTrigger of [true, false]) {
      const tasks = matching.filter((row) => row.shouldTrigger === shouldTrigger);

      if (!tasks.length) continue;

      const counts = arms.map((arm) => {
        const armRows = tasks.filter((row) => row.arm === arm.name);

        return {
          arm: arm.name,
          hash: arm.hash,
          passed: armRows.filter((row) => row.status === "passed").length,
          completed: armRows.filter((row) => row.status !== "blocked").length,
        };
      });

      yield* Console.log(host, environment, shouldTrigger ? "positive" : "negative", summarize(counts));
    }
  });
