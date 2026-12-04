import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { harnesses } from "../src/harness/registry";
import { checkManifests } from "../src/manifests/check";
import { buildReleaseTree } from "../scripts/build-release-tree";

const repo = join(import.meta.dir, "..");
let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "composio-release-")); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("version bump updates all manifests together and rejects an equal or lower version", () => {
  buildReleaseTree(repo, root);
  const run = (v: string) => Bun.spawnSync([process.execPath, join(repo, "scripts/set-version.ts"), v], { cwd: root });
  expect(run("2.3.4").exitCode).toBe(0);
  for (const h of harnesses) expect(JSON.parse(readFileSync(join(root, h.manifest), "utf8")).version).toBe("2.3.4");
  checkManifests(root);
  for (const value of ["2.3.4", "1.0.0", "02.4.0", "3.0.x"]) expect(run(value).exitCode).toBe(1);
});

test("built plugin contains each registered input and excludes development files", () => {
  buildReleaseTree(repo, root);
  checkManifests(root);
  for (const h of harnesses) {
    const paths = [h.manifest, ...h.marketplaces, h.skills, ...(h.mcp ? [h.mcp] : [])];
    for (const path of paths) expect(existsSync(join(root, path))).toBe(true);
  }
  for (const path of ["src", "scripts", "tests", "evals", ".github", "node_modules", ".git"]) expect(existsSync(join(root, path))).toBe(false);
});

function publicationFixture() {
  const remote = join(root, "remote.git");
  const work = join(root, "work");
  const release = join(root, "release");
  mkdirSync(work);
  mkdirSync(release);
  buildReleaseTree(repo, release);
  const git = (...args: string[]) => {
    const run = Bun.spawnSync(["git", ...args], { cwd: work });
    if (run.exitCode) throw new Error(run.stderr.toString());
    return run.stdout.toString().trim();
  };
  git("init", "--bare", remote);
  git("init");
  git("-c", "user.name=test", "-c", "user.email=test@invalid", "commit", "--no-gpg-sign", "--allow-empty", "-m", "init");
  git("remote", "add", "origin", remote);
  const tag = "v" + JSON.parse(readFileSync(join(release, "package.json"), "utf8")).version;
  const bin = join(root, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), "#!/bin/sh\ntest \"$1 $2\" = 'release view'\n", { mode: 0o755 });
  const publish = () => Bun.spawnSync(["bash", join(repo, "scripts/publish-release.sh"), release], {
    cwd: work, env: { ...process.env, PATH: bin + ":" + process.env.PATH, ACTUAL_NPM: Bun.which("npm")!, TEST_ROOT: root },
  });
  return { bin, git, publish, tag };
}

test("a completed version tag skips npm publication", () => {
  const { bin, git, publish, tag } = publicationFixture();
  git("tag", tag);
  git("push", "origin", tag);
  writeFileSync(join(bin, "npm"), "#!/bin/sh\necho 'Unexpected npm call' >&2\nexit 3\n", { mode: 0o755 });
  const result = publish();
  expect(result.stderr.toString()).not.toContain("Unexpected npm call");
  expect(result.exitCode).toBe(0);
});

test("resumes a published npm tarball after an interrupted push", () => {
  const { bin, git, publish, tag } = publicationFixture();
  const hook = join(root, "remote.git/hooks/pre-receive");
  writeFileSync(hook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  writeFileSync(join(bin, "npm"), `#!/bin/sh
set -eu
case "$1" in
  pack) exec "$ACTUAL_NPM" "$@" ;;
  view) if test -f "$TEST_ROOT/published"; then cat "$TEST_ROOT/published"; else echo E404 >&2; exit 1; fi ;;
  publish)
    test ! -f "$TEST_ROOT/published"
    printf '"sha512-%s"\\n' "$(openssl dgst -sha512 -binary "$2" | openssl base64 -A)" > "$TEST_ROOT/published"
    ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 });
  expect(publish().exitCode).toBe(1);
  expect(existsSync(join(root, "published"))).toBe(true);
  expect(git("ls-remote", "--tags", "origin")).toBe("");
  rmSync(hook);
  const retried = publish();
  if (retried.exitCode) throw new Error(retried.stderr.toString());
  expect(git("ls-remote", "--tags", "origin")).toContain(tag);
  git("fetch", "--quiet", "origin", "release");
  expect(git("show", "FETCH_HEAD:skills/composio/SKILL.md")).toContain("name: composio");
  expect(git("ls-tree", "--name-only", "FETCH_HEAD")).not.toContain("scripts");
});
