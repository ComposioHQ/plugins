import { resolve } from "node:path";
import { harnesses } from "../src/harness/registry";
import { checkManifests } from "../src/manifests/check";

const tree = Bun.argv[2];
if (!tree) throw new Error("Pass the plugin-only release directory to validate.");
checkManifests(tree);
for (const host of harnesses) {
  if (!host.validate) continue;
  const result = Bun.spawnSync([host.binary, ...host.validate(resolve(tree))], { stdio: ["ignore", "inherit", "inherit"] });
  if (result.exitCode !== 0) process.exit(result.exitCode || 1);
}
