import { resolve } from "node:path";
import { harnesses } from "../src/harness/registry";
import { checkManifests } from "../src/manifests/check";

const tree = Bun.argv[2];
if (!tree) throw new Error("Pass the plugin-only release directory to validate.");
checkManifests(tree);
for (const host of harnesses) {
  const flags = host.id === "claude" || host.id === "antigravity" ? ["--strict"] : [];
  if (host.id !== "claude" && host.id !== "antigravity" && host.id !== "grok") continue;
  const result = Bun.spawnSync([host.binary, "plugin", "validate", resolve(tree), ...flags], { stdio: ["ignore", "inherit", "inherit"] });
  if (result.exitCode !== 0) process.exit(result.exitCode || 1);
}
