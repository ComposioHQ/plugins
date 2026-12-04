import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createCell } from "../src/harness/cell";
import { installAndList } from "../src/harness/install";
import { harnesses } from "../src/harness/registry";
import { buildReleaseTree } from "./build-release-tree";

const root = mkdtempSync(join(tmpdir(), "composio-install-"));
try {
  const source = join(root, "release");
  buildReleaseTree(resolve(import.meta.dir, ".."), source);
  console.log("Harness       Status");
  for (const host of harnesses) {
    const cell = createCell(host);
    try {
      const result = await installAndList(host, source, cell);
      console.log(host.id.padEnd(14) + result.status + (result.status === "passed" ? "" : "  " + result.reason));
      if (result.status !== "passed") {
        if (result.detail) console.error(result.detail);
        process.exitCode = 1;
      }
    } finally {
      cell.cleanup();
    }
  }
  console.log("opencode      deferred");
} finally {
  rmSync(root, {recursive: true, force: true});
}
