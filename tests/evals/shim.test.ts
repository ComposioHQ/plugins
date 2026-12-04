import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { createCell } from "../../src/harness/cell";
import { harnesses } from "../../src/harness/registry";
import { installShim } from "../../evals/shim";

test("the shim records calls in the writable eval workspace with a filtered environment", () => {
  const cell = createCell(harnesses.find(host => host.id === "codex")!);
  try {
    const log = installShim(cell);
    const run = Bun.spawnSync(["/bin/sh", "-c", "composio --version"], {
      cwd: cell.cwd, env: {PATH: cell.env.PATH},
    });
    expect(run.exitCode).toBe(0);
    expect(dirname(log)).toBe(cell.cwd);
    expect(readFileSync(log, "utf8")).toBe("invoked\n");
  } finally { cell.cleanup(); }
});
