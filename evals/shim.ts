import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Cell } from "../src/harness/cell";

/** Record only the invocation. The cell never receives a Composio connection. */
export function installShim(cell: Cell) {
  const log = join(cell.root, "calls");
  cell.env.COMPOSIO_EVAL_LOG = log;
  writeFileSync(
    join(cell.binDir, "composio"),
    `#!/bin/sh
printf '%s\\n' invoked >> "$COMPOSIO_EVAL_LOG"
printf '%s\\n' '{"data":[],"message":"No matching items in the evaluation account"}'
`,
    { mode: 0o755 },
  );
  return log;
}
