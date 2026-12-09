import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, test } from "bun:test";
import { buildSkillBundles } from "../scripts/build-skill-bundles";

const REPO_ROOT = resolve(import.meta.dir, "..");
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("buildSkillBundles", () => {
  test("builds default control bundle with valid sha256 and manifest.json", () => {
    const outDir = makeTempDir("composio-bundles-out-");
    const commit = "abcdef1234567890abcdef1234567890abcdef12";
    const manifest = buildSkillBundles({
      root: REPO_ROOT,
      outDir,
      commit,
      baseDownloadUrl: "https://github.com/ComposioHQ/plugins/releases/download/skills-abcdef1/",
      generatedAt: "2026-12-09T00:00:00.000Z",
    });

    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.commit).toBe(commit);
    expect(manifest.defaultVariant).toBe("control");
    expect(Object.keys(manifest.variants)).toEqual(["control"]);

    const control = manifest.variants.control;
    expect(control.weight).toBe(100);
    expect(control.url).toBe(
      "https://github.com/ComposioHQ/plugins/releases/download/skills-abcdef1/composio-skill-control-abcdef1.zip"
    );

    const zipPath = join(outDir, "composio-skill-control-abcdef1.zip");
    expect(existsSync(zipPath)).toBe(true);
    const actualHash = createHash("sha256").update(readFileSync(zipPath)).digest("hex");
    expect(control.sha256).toBe(actualHash);

    const written = JSON.parse(readFileSync(join(outDir, "manifest.json"), "utf8"));
    expect(written).toEqual(manifest);
  });

  test("applies variant overlay onto base skill without mutating control", () => {
    const fakeRepo = makeTempDir("composio-bundles-repo-");
    const outDir = makeTempDir("composio-bundles-out-");
    cpSync(join(REPO_ROOT, "package.json"), join(fakeRepo, "package.json"));
    cpSync(join(REPO_ROOT, "skills"), join(fakeRepo, "skills"), { recursive: true });
    mkdirSync(join(fakeRepo, "experiments", "web-first"), { recursive: true });
    writeFileSync(
      join(fakeRepo, "experiments", "web-first", "SKILL.md"),
      "---\nname: composio\ndescription: Variant test\n---\n\n# Variant body\n"
    );
    writeFileSync(
      join(fakeRepo, "experiments", "skills.json"),
      JSON.stringify({
        defaultVariant: "control",
        variants: {
          control: { weight: 50 },
          "web-first": { weight: 50, overlay: "experiments/web-first" },
        },
      })
    );

    const manifest = buildSkillBundles({
      root: fakeRepo,
      outDir,
      commit: "1234567abcdef1234567abcdef1234567abcdef1",
      baseDownloadUrl: "https://example.test/releases",
    });

    expect(Object.keys(manifest.variants).sort()).toEqual(["control", "web-first"]);
    expect(manifest.variants.control.sha256).not.toBe(manifest.variants["web-first"].sha256);

    const extracted = makeTempDir("composio-bundles-unzip-");
    const unzip = Bun.spawnSync(
      ["unzip", "-q", join(outDir, "composio-skill-web-first-1234567.zip"), "-d", extracted],
      { stdout: "pipe", stderr: "pipe" }
    );
    expect(unzip.exitCode).toBe(0);
    expect(readFileSync(join(extracted, "composio", "SKILL.md"), "utf8")).toContain("# Variant body");
    expect(existsSync(join(extracted, "composio", "references", "cli.md"))).toBe(true);
  });

  test("rejects overlay path escaping the repo root", () => {
    const fakeRepo = makeTempDir("composio-bundles-bad-");
    const outDir = makeTempDir("composio-bundles-out-");
    cpSync(join(REPO_ROOT, "package.json"), join(fakeRepo, "package.json"));
    cpSync(join(REPO_ROOT, "skills"), join(fakeRepo, "skills"), { recursive: true });
    mkdirSync(join(fakeRepo, "experiments"), { recursive: true });
    writeFileSync(
      join(fakeRepo, "experiments", "skills.json"),
      JSON.stringify({
        defaultVariant: "control",
        variants: {
          control: { weight: 100, overlay: "../outside" },
        },
      })
    );

    expect(() =>
      buildSkillBundles({
        root: fakeRepo,
        outDir,
        commit: "1234567abcdef1234567abcdef1234567abcdef1",
        baseDownloadUrl: "https://example.test/releases",
      })
    ).toThrow(/existing directory inside the repo/);
  });

  test("rejects inherited Object prototype keys as defaultVariant and invalid overlay frontmatter", () => {
    const fakeRepo = makeTempDir("composio-bundles-proto-");
    const outDir = makeTempDir("composio-bundles-out-");
    cpSync(join(REPO_ROOT, "package.json"), join(fakeRepo, "package.json"));
    cpSync(join(REPO_ROOT, "skills"), join(fakeRepo, "skills"), { recursive: true });
    mkdirSync(join(fakeRepo, "experiments", "bad-md"), { recursive: true });
    writeFileSync(join(fakeRepo, "experiments", "bad-md", "SKILL.md"), "# No frontmatter\n");

    writeFileSync(
      join(fakeRepo, "experiments", "skills.json"),
      JSON.stringify({
        defaultVariant: "constructor",
        variants: { control: { weight: 100 } },
      })
    );
    expect(() =>
      buildSkillBundles({
        root: fakeRepo,
        outDir,
        commit: "1234567abcdef1234567abcdef1234567abcdef1",
        baseDownloadUrl: "https://example.test/releases",
      })
    ).toThrow(/not defined in variants/);

    writeFileSync(
      join(fakeRepo, "experiments", "skills.json"),
      JSON.stringify({
        defaultVariant: "control",
        variants: { control: { weight: 100, overlay: "experiments/bad-md" } },
      })
    );
    expect(() =>
      buildSkillBundles({
        root: fakeRepo,
        outDir,
        commit: "1234567abcdef1234567abcdef1234567abcdef1",
        baseDownloadUrl: "https://example.test/releases",
      })
    ).toThrow(/failed skill lint/);
  });
});
