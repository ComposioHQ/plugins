import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildReleaseTree } from "../../scripts/build-release-tree";
import { extract, hashTree } from "../../evals/extract";

test("an arm uses the skill committed at its ref and rejects pre-plugin history", () => {
  const dir = mkdtempSync(join(tmpdir(), "eval-arm-"));
  try {
    const repo = join(dir, "repo");
    const git = (...args: string[]) =>
      execFileSync("git", [
        "-c",
        "user.email=test@example.test",
        "-c",
        "user.name=Test",
        "-C",
        repo,
        ...args,
      ]);
    buildReleaseTree(process.cwd(), repo);
    git("init", "--quiet");
    git("commit", "-q", "--allow-empty", "-m", "empty");
    git("add", ".");
    git("commit", "-q", "-m", "plugin");
    const file = "skills/composio/SKILL.md";
    const original = readFileSync(join(repo, file), "utf8");
    writeFileSync(join(repo, file), original + "\nUpdated.\n");
    extract(repo, join(dir, "before"), "HEAD");
    extract(repo, join(dir, "after"));
    expect(readFileSync(join(dir, "before", file), "utf8")).toBe(original);
    expect(hashTree(join(dir, "before"))).not.toBe(
      hashTree(join(dir, "after")),
    );
    expect(() => extract(repo, join(dir, "missing"), "HEAD^")).toThrow();
    expect(existsSync(join(dir, "missing"))).toBeFalse();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
