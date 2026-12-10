import { Effect, Schema, Stream } from "effect";
import type { ChildProcess } from "effect/process";

export class ProcessOutputLimitExceeded extends Schema.TaggedError<ProcessOutputLimitExceeded>()(
  "ProcessOutputLimitExceeded",
  {
    message: Schema.String,
    maxBytes: Schema.Number,
  },
) {}

export const capture = (command: ChildProcess.Command, maxBytes = Infinity) =>
  Effect.scoped(
    Effect.gen(function* () {
      const child = yield* command;

      const collect = (stream: typeof child.stdout) =>
        stream.pipe(
          Stream.runFoldEffect(
            () => ({ chunks: new Array<Uint8Array>(), bytes: 0 }),
            (output, chunk) => {
              output.bytes += chunk.byteLength;

              if (output.bytes > maxBytes) {
                return Effect.fail(
                  new ProcessOutputLimitExceeded({
                    message: "Command output exceeds the byte limit",
                    maxBytes,
                  }),
                );
              }

              output.chunks.push(chunk);
              return Effect.succeed(output);
            },
          ),
          Effect.map(({ chunks, bytes }) => Buffer.concat(chunks, bytes)),
        );

      return yield* Effect.all(
        {
          stdout: collect(child.stdout),
          stderr: collect(child.stderr),
          exitCode: child.exitCode,
        },
        { concurrency: "unbounded" },
      );
    }),
  );
