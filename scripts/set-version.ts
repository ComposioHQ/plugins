import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { harnesses } from "../src/harness/registry";
import { checkManifests, stableVersion } from "../src/manifests/check";

function setVersion(version: string) {
  if (!stableVersion.test(version)) throw new Error("Use a version in x.y.z format.");
  checkManifests(".");
  const current = JSON.parse(readFileSync("package.json", "utf8")).version;
  if (Bun.semver.order(version, current) <= 0) throw new Error(`Version must be higher than ${current}.`);

  const manifests = new Set(harnesses.map(host => host.manifest));
  const catalogs = harnesses.flatMap(host => host.marketplaces);
  const updates = new Map<string, string>();
  for (const file of [...manifests, ...catalogs]) {
    const data = JSON.parse(readFileSync(file, "utf8"));
    if (manifests.has(file)) data.version = version;
    else if (data.plugins[0].version !== undefined) data.plugins[0].version = version;
    else continue;
    updates.set(file, JSON.stringify(data, null, 2) + "\n");
  }

  const staging = mkdtempSync(".set-version-");
  try {
    let index = 0;
    for (const content of updates.values()) writeFileSync(join(staging, String(index++)), content);
    index = 0;
    for (const file of updates.keys()) renameSync(join(staging, String(index++)), file);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

try {
  if (Bun.argv.length !== 3) throw new Error("Usage: bun run set-version <x.y.z>");
  setVersion(Bun.argv[2]);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
