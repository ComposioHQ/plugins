import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { harnesses } from "../src/harness/registry";

// Build both the install probe and the published package from this same file set.
export function buildReleaseTree(source: string, dest: string): void {
  const target = resolve(dest);
  const root = resolve(source);
  if (existsSync(target) && (!lstatSync(target).isDirectory() || readdirSync(target).length))
    throw new Error("Release destination must be an empty directory: " + target);
  const paths = new Set(["README.md", "LICENSE", "assets/logo.png"]);
  for (const host of harnesses) {
    paths.add(host.manifest);
    paths.add(host.skills);
    for (const path of host.marketplaces) paths.add(path);
    if (host.mcp) paths.add(host.mcp);
  }

  mkdirSync(dirname(target), {recursive: true});
  const staging = mkdtempSync(join(dirname(target), ".plugin-release-"));
  try {
    for (const path of paths) {
      const original = join(root, path);
      const copy = join(staging, path);
      mkdirSync(dirname(copy), {recursive: true});
      if (path === "package.json") {
        const {name, version, description, license, repository, pi} = JSON.parse(readFileSync(original, "utf8"));
        writeFileSync(copy, JSON.stringify({name, version, description, license, repository, pi}, null, 2) + "\n");
      } else {
        cpSync(original, copy, {recursive: true, filter: file => {
          const info = lstatSync(file);
          if (!info.isDirectory() && (!info.isFile() || info.mode & 0o111))
            throw new Error("Expected a static plugin file: " + file);
          return true;
        }});
      }
    }
    renameSync(staging, target);
  } finally {
    rmSync(staging, {recursive: true, force: true});
  }
}

if (import.meta.main) {
  if (Bun.argv.length !== 3) {
    console.error("Usage: bun run build:release <empty-or-new-directory>");
    process.exit(2);
  }
  buildReleaseTree(resolve(import.meta.dir, ".."), Bun.argv[2]);
}
