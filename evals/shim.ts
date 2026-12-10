import { Effect, FileSystem, Path } from "effect";
import type { Cell } from "../src/harness/cell";

/** Record only the invocation. The cell never receives a Composio connection. */
export const installShim = (cell: Cell) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const log = path.join(cell.cwd, ".composio-calls");

    yield* fs.writeFileString(
      path.join(cell.binDir, "composio"),
      `#!/bin/sh
set -e
printf '%s\\n' invoked >> '${log.replaceAll("'", "'\\''")}'
printf '%s\\n' '{"data":[],"message":"No matching items in the evaluation account"}'
`,
      { mode: 0o755 },
    );
    return log;
  });
