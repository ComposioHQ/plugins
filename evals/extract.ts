import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildReleaseTree } from "../scripts/build-release-tree";
import { validName } from "../src/authoring/new-skill";

export function extract(root: string, dest: string, ref?: string) {
  if (!ref) return buildReleaseTree(root, dest);
  const git = (args: string[]) =>
    execFileSync("git", ["-C", root, ...args], { maxBuffer: 64 * 1024 * 1024 });
  const sha = git([
    "rev-parse",
    "--verify",
    "--end-of-options",
    ref + "^{commit}",
  ])
    .toString()
    .trim();
  const directory = mkdtempSync(join(tmpdir(), "plugin-ref-"));
  try {
    execFileSync("tar", ["-xf", "-", "-C", directory], {
      input: git(["archive", sha]),
    });
    buildReleaseTree(directory, dest);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export function hashTree(root: string) {
  const hash = createHash("sha256");
  const walk = (dir: string) => {
    for (const name of readdirSync(join(root, dir)).sort()) {
      const path = join(dir, name);
      if (statSync(join(root, path)).isDirectory()) walk(path);
      else
        hash
          .update(path)
          .update("\0")
          .update(
            createHash("sha256")
              .update(readFileSync(join(root, path)))
              .digest(),
          );
    }
  };
  walk("");
  return hash.digest("hex");
}

export function applyVariant(
  root: string,
  variant: { skill: string; description: string },
) {
  if (
    !validName(variant.skill) ||
    typeof variant.description !== "string" ||
    !variant.description.trim() ||
    variant.description.length > 1024
  )
    throw Error("Invalid skill description variant");
  const file = join(root, "skills", variant.skill, "SKILL.md");
  const text = readFileSync(file, "utf8");
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?=\r?\n|$)/.exec(text);
  if (!header) throw Error("Missing skill frontmatter in " + file);
  const fields = Bun.YAML.parse(header[1]) as {
    name: string;
    description: string;
  };
  if (fields.name !== variant.skill)
    throw Error("Variant skill does not match " + file);
  writeFileSync(
    file,
    `---\nname: ${fields.name}\ndescription: ${JSON.stringify(variant.description)}\n---` +
      text.slice(header[0].length),
  );
}
