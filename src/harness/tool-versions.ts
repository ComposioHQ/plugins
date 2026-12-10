import { Effect, FileSystem, Path, Schema } from "effect";

class ToolLockParseError extends Schema.TaggedError<ToolLockParseError>()("ToolLockParseError", {
  message: Schema.String,
  cause: Schema.Unknown,
}) {}

const Lockfile = Schema.Struct({
  tools: Schema.Record(Schema.String, Schema.NonEmptyArray(Schema.Struct({ version: Schema.String }))),
});

export const readLockedToolVersions = (root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const contents = yield* fs.readFileString(path.join(root, "mise.lock"));
    const lock = yield* Effect.try({
      try: () => Bun.TOML.parse(contents),
      catch: (cause) => new ToolLockParseError({ message: "Could not parse mise.lock", cause }),
    });
    const { tools } = yield* Schema.decodeUnknownEffect(Lockfile)(lock);
    return Object.fromEntries(Object.entries(tools).map(([name, [pin]]) => [name, pin.version]));
  });
