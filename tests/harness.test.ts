import { afterEach, expect, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createCell, type Cell } from "../src/harness/cell";
import { installAndList } from "../src/harness/install";
import { harnesses } from "../src/harness/registry";

const claude = harnesses[0]!;
const cells: Cell[] = [];
function fresh() {
  const cell = createCell(claude);
  cells.push(cell);
  return cell;
}
afterEach(() => cells.splice(0).forEach(cell => cell.cleanup()));

test("a second cell starts with an empty home and independent working directory", () => {
  const first = fresh();
  writeFileSync(join(first.home, "previous"), "1");
  const second = fresh();
  expect(second.cwd).not.toBe(first.cwd);
  expect(existsSync(join(second.home, "previous"))).toBe(false);
});

test("each harness uses its native installation commands", () => {
  expect(harnesses.map(host => host.install("/source"))).toEqual([
    [["plugin", "marketplace", "add", "/source"], ["plugin", "install", "composio@composio-plugins"]],
    [["plugin", "marketplace", "add", "/source"], ["plugin", "add", "composio@composio-plugins"]],
    [["install", "/source"]],
    [["plugin", "install", "/source"]],
    [["plugin", "install", "/source", "--trust"]],
  ]);
});

test("an absent binary and a version mismatch give different blocked reasons", async () => {
  const cell = fresh();
  expect(await installAndList(claude, "/source", cell, cell.binDir)).toMatchObject({status: "blocked", reason: "host-not-installed"});
  writeFileSync(join(cell.binDir, "claude"), "#!/bin/sh\necho '0.0.1'\n", { mode: 0o755 });
  expect(await installAndList(claude, "/source", cell, cell.binDir)).toMatchObject({status: "blocked", reason: "host-version-mismatch"});
});

test("missing skills report the actual listing even if the plugin name matches", async () => {
  const cell = fresh();
  writeFileSync(join(cell.binDir, "claude"), `#!/bin/sh
case "$1 $2" in
  '--version ') echo '2.1.336 (Claude Code)' ;;
  'plugin details') printf 'Source: composio@composio-plugins\\n  Skills (1)  unrelated\\n' ;;
esac
`, { mode: 0o755 });
  const result = await installAndList(claude, "/source", cell, cell.binDir);
  expect(result).toMatchObject({ status: "failed" });
  if (result.status === "failed") expect(result.detail).toContain("Skills (1)  unrelated");
});
