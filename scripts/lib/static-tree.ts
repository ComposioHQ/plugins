import { Effect, FileSystem, Path, Schema } from "effect";
import type { PlatformError } from "effect/PlatformError";

class NonStaticFile extends Schema.TaggedError<NonStaticFile>()("NonStaticFile", {
  message: Schema.String,
}) {}

export function copyStaticTree(
  source: string,
  dest: string,
): Effect.Effect<void, NonStaticFile | PlatformError, FileSystem.FileSystem | Path.Path> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const info = yield* fs.lstat(source);

    if (info.type === "Directory") {
      const relative = path.relative(source, dest);

      if (
        relative === "" ||
        (relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative))
      ) {
        return yield* new NonStaticFile({ message: `Cannot copy a plugin directory into itself: ${source} → ${dest}` });
      }

      yield* fs.makeDirectory(dest, { recursive: true });

      for (const entry of yield* fs.readDirectory(source)) {
        yield* copyStaticTree(path.join(source, entry), path.join(dest, entry));
      }
    } else if (info.type === "File" && (info.mode & 0o111) === 0) {
      yield* fs.copyFile(source, dest);
    } else {
      return yield* new NonStaticFile({ message: "Expected a static non-executable plugin file: " + source });
    }
  });
}
