import { Effect, FileSystem, Path, Schema } from "effect";

class ToolLockParseError extends Schema.TaggedError<ToolLockParseError>()("ToolLockParseError", {
  message: Schema.String,
  cause: Schema.Unknown,
}) {}

class MissingToolVersion extends Schema.TaggedError<MissingToolVersion>()("MissingToolVersion", {
  message: Schema.String,
  binaries: Schema.Array(Schema.String),
}) {}

const Lockfile = Schema.Struct({
  tools: Schema.Record(Schema.String, Schema.NonEmptyArray(Schema.Struct({ version: Schema.String }))),
});

export const readLockedToolVersions = <const Binary extends string>(root: string, binaries: readonly Binary[]) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const contents = yield* fs.readFileString(path.join(root, "mise.lock"));
    const lock = yield* Effect.try({
      try: () => Bun.TOML.parse(contents),
      catch: (cause) => new ToolLockParseError({ message: "Could not parse mise.lock", cause }),
    });
    const { tools } = yield* Schema.decodeUnknownEffect(Lockfile)(lock);
    const missing = binaries.filter((binary) => !Object.hasOwn(tools, binary));

    if (missing.length) {
      return yield* new MissingToolVersion({
        message: "Missing lockfile entry for " + missing.join(", "),
        binaries: missing,
      });
    }

    // SAFETY: The schema guarantees a version string and the missing-key check covers every requested binary.
    return Object.fromEntries(binaries.map((binary) => [binary, tools[binary][0].version])) as Record<Binary, string>;
  });
