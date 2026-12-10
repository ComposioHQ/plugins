import { Effect, Schema } from "effect";
import { ChildProcess } from "effect/process";
import { capture } from "../../src/process.ts";

class CommandFailed extends Schema.TaggedError<CommandFailed>()("CommandFailed", {
  message: Schema.String,
  exitCode: Schema.Number,
}) {}

export const runCommand = (
  command: string,
  args: ReadonlyArray<string>,
  options?: { cwd?: string; env?: Record<string, string | undefined> },
) =>
  capture(
    ChildProcess.make(command, args, {
      ...options,
      stdin: "ignore",
      extendEnv: true,
      forceKillAfter: "2 seconds",
    }),
  ).pipe(
    Effect.map(({ exitCode, stdout, stderr }) => ({
      exitCode: Number(exitCode),
      stdout: stdout.toString("utf8"),
      stderr: stderr.toString("utf8"),
    })),
  );

export const checkedCommand = (
  command: string,
  args: ReadonlyArray<string>,
  options?: { cwd?: string; env?: Record<string, string | undefined> },
) =>
  Effect.gen(function* () {
    const result = yield* runCommand(command, args, options);

    if (result.exitCode !== 0) {
      return yield* new CommandFailed({
        message: `Command failed (${result.exitCode}): ${[command, ...args].join(" ")}\n${result.stderr.trim()}`,
        exitCode: result.exitCode,
      });
    }

    return result.stdout.trim();
  });
