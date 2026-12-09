import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildSkillBundles } from "./build-skill-bundles";

const MANIFEST_BRANCH = "skills-manifest";

interface RunResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

function run(
  cmd: readonly string[],
  options?: { readonly cwd?: string; readonly env?: Record<string, string | undefined> }
): RunResult {
  const proc = Bun.spawnSync([...cmd], {
    cwd: options?.cwd,
    env: options?.env ? { ...process.env, ...options.env } : process.env,
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    exitCode: proc.exitCode,
    stdout: proc.stdout.toString().trim(),
    stderr: proc.stderr.toString().trim(),
  };
}

function runOrThrow(
  cmd: readonly string[],
  options?: { readonly cwd?: string; readonly env?: Record<string, string | undefined> }
): string {
  const result = run(cmd, options);
  if (result.exitCode !== 0) {
    throw new Error(`Command failed (${result.exitCode}): ${cmd.join(" ")}\n${result.stderr}`);
  }
  return result.stdout;
}

function publishReleaseAssets(options: {
  readonly tag: string;
  readonly sha: string;
  readonly outDir: string;
}): void {
  const { tag, sha, outDir } = options;
  const assets = readdirSync(outDir)
    .filter((file) => file.endsWith(".zip") || file === "manifest.json")
    .map((file) => join(outDir, file));

  const existing = run(["gh", "release", "view", tag]);
  if (existing.exitCode === 0) {
    // Reuse published ZIPs and their matching manifest on reruns so client checksums stay valid.
    const downloaded = run([
      "gh",
      "release",
      "download",
      tag,
      "-p",
      "manifest.json",
      "-D",
      outDir,
      "--clobber",
    ]);
    if (downloaded.exitCode === 0) {
      console.log(`Reusing published release ${tag} and its manifest.json.`);
      return;
    }
    run(["gh", "release", "upload", tag, ...assets]);
    return;
  }

  runOrThrow([
    "gh",
    "release",
    "create",
    tag,
    ...assets,
    "--target",
    sha,
    "--title",
    `Skill bundles ${tag}`,
    "--notes",
    `Automated skill bundle release for ${sha}.`,
  ]);
}

function updateManifestBranch(options: {
  readonly repoRoot: string;
  readonly sha: string;
  readonly manifestPath: string;
}): void {
  const { repoRoot, sha, manifestPath } = options;
  const gitDir = runOrThrow(["git", "rev-parse", "--absolute-git-dir"], { cwd: repoRoot });
  const remoteLine = runOrThrow(
    ["git", "ls-remote", "--heads", "origin", `refs/heads/${MANIFEST_BRANCH}`],
    { cwd: repoRoot }
  );
  const previous = remoteLine.split(/\s+/)[0] || "";
  const parents: string[] = [];

  if (previous) {
    runOrThrow(["git", "fetch", "--no-tags", "origin", previous], { cwd: repoRoot });
    const published = run(["git", "show", `${previous}:manifest.json`], { cwd: repoRoot });
    if (published.exitCode === 0) {
      try {
        const parsed = JSON.parse(published.stdout) as { commit?: unknown };
        if (
          typeof parsed.commit === "string" &&
          parsed.commit.length > 0 &&
          parsed.commit !== sha
        ) {
          const ancestor = run(
            ["git", "merge-base", "--is-ancestor", sha, parsed.commit],
            { cwd: repoRoot }
          );
          if (ancestor.exitCode === 0) {
            console.log(
              `Skipping manifest update: ${parsed.commit} is already newer than ${sha}.`
            );
            return;
          }
        }
      } catch {
        // Ignore malformed previous manifest and advance cleanly.
      }
    }
    parents.push("-p", previous);
  }

  const workDir = mkdtempSync(join(tmpdir(), "composio-manifest-branch-"));
  try {
    copyFileSync(manifestPath, join(workDir, "manifest.json"));
    const gitEnv = {
      GIT_DIR: gitDir,
      GIT_WORK_TREE: workDir,
      GIT_INDEX_FILE: join(workDir, ".index"),
    };
    runOrThrow(["git", "add", "--force", "--", "manifest.json"], { cwd: workDir, env: gitEnv });
    const tree = runOrThrow(["git", "write-tree"], { cwd: workDir, env: gitEnv });
    const commit = runOrThrow(
      [
        "git",
        "-c",
        "user.name=github-actions",
        "-c",
        "user.email=41898282+github-actions[bot]@users.noreply.github.com",
        "commit-tree",
        tree,
        ...parents,
        "-m",
        `Update skill manifest for ${sha.slice(0, 7)}`,
      ],
      { cwd: workDir, env: gitEnv }
    );

    const pushArgs = previous
      ? [
          "git",
          "push",
          `--force-with-lease=refs/heads/${MANIFEST_BRANCH}:${previous}`,
          "origin",
          `${commit}:refs/heads/${MANIFEST_BRANCH}`,
        ]
      : ["git", "push", "origin", `${commit}:refs/heads/${MANIFEST_BRANCH}`];
    runOrThrow(pushArgs, { cwd: repoRoot });
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

export function publishSkills(options: {
  readonly repoRoot: string;
  readonly repository: string;
  readonly sha: string;
}): void {
  const { repoRoot, repository, sha } = options;
  const shortSha = sha.slice(0, 7);
  const tag = `skills-${shortSha}`;
  const outDir = mkdtempSync(join(tmpdir(), "composio-skill-publish-"));
  try {
    const baseDownloadUrl = `https://github.com/${repository}/releases/download/${tag}`;
    const manifest = buildSkillBundles({
      root: repoRoot,
      outDir,
      commit: sha,
      baseDownloadUrl,
    });
    console.log(
      `Built ${Object.keys(manifest.variants).length} skill bundle(s) for ${tag}.`
    );

    publishReleaseAssets({ tag, sha, outDir });
    const manifestPath = join(outDir, "manifest.json");
    if (!existsSync(manifestPath)) {
      throw new Error(`Expected manifest at ${manifestPath}`);
    }
    // Validate JSON before pushing to the manifest branch.
    JSON.parse(readFileSync(manifestPath, "utf8"));
    updateManifestBranch({ repoRoot, sha, manifestPath });
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const sha = process.env.GITHUB_SHA?.trim();
  const repository = process.env.GITHUB_REPOSITORY?.trim();
  if (!sha || !repository) {
    console.error("GITHUB_SHA and GITHUB_REPOSITORY must be set.");
    process.exit(2);
  }
  publishSkills({
    repoRoot: resolve(import.meta.dir, ".."),
    repository,
    sha,
  });
}
