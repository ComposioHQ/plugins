import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { harnesses, marketplace, mcpUrl, plugin } from "../harness/registry";

export const stableVersion = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;

export function checkManifests(root: string): void {
  const errors: string[] = [];
  function read(path: string, host: string) {
    try {
      const data = JSON.parse(readFileSync(join(root, path), "utf8"));
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("expected an object");
      return data;
    } catch (error) {
      errors.push(`${host} ${path}: ${error instanceof Error ? error.message : error}`);
      return {};
    }
  }
  function pointsTo(path: unknown, expected: string) {
    if (typeof path !== "string" || !path.startsWith("./") && path !== expected) return false;
    const target = resolve(root, path);
    const canonical = resolve(root, expected);
    return target === canonical && existsSync(target) && realpathSync(target) === canonical;
  }
  root = realpathSync(root);
  const pkg = read("package.json", "pi");
  if (typeof pkg.version !== "string" || !stableVersion.test(pkg.version)) errors.push("package.json: expected an x.y.z version");
  if (typeof pkg.name !== "string" || !pkg.name.trim()) errors.push("package.json: missing npm package name");
  for (const key of ["dependencies", "optionalDependencies", "peerDependencies", "bundledDependencies", "bundleDependencies"]) {
    if (Object.keys(pkg[key] ?? {}).length) errors.push(`package.json: remove runtime ${key}`);
  }
  for (const key of Object.keys(pkg.scripts ?? {})) {
    if (/^(?:pre|post)?(?:install|prepare|pack|publish)$|^prepublishOnly$|^predependencies$|^dependencies$|^postdependencies$/.test(key)) {
      errors.push(`package.json: remove the ${key} lifecycle script`);
    }
  }
  const skills = join(root, "skills");
  if (!existsSync(join(skills, plugin, "SKILL.md"))) errors.push(`skills/${plugin}/SKILL.md: routing skill is missing`);
  if (existsSync(skills) && statSync(skills).isDirectory()) {
    for (const dir of readdirSync(skills, { withFileTypes: true })) {
      if (!dir.isDirectory() || !existsSync(join(skills, dir.name, "SKILL.md"))) {
        errors.push(`skills/${dir.name}: expected a skill directory containing SKILL.md`);
      }
    }
  }
  for (const host of harnesses) {
    const { id, manifest, mcp } = host;
    const data = id === "pi" ? pkg : read(manifest, id);
    const report = (message: string) => errors.push(`${id} ${manifest}: ${message}`);
    if (id !== "pi" && data.name !== plugin) report(`expected plugin name ${plugin}`);
    if (data.version !== pkg.version) report(`expected version ${pkg.version}`);
    const declared = id === "pi" ? data.pi?.skills : id === "antigravity" ? [host.skills] : [data.skills];
    if (!Array.isArray(declared) || declared.length !== 1 || !pointsTo(declared[0], "skills") || !pointsTo(host.skills, "skills")) {
      report("expected exactly the shared skills/ directory");
    }
    if (data.hooks !== undefined || (id === "pi" && data.pi?.extensions !== undefined)) report("remove executable hooks or extensions");
    if (mcp) {
      if (id !== "antigravity" && !pointsTo(data.mcpServers, mcp)) report(`expected mcpServers to reference ${mcp}`);
      const servers = read(mcp, id).mcpServers;
      const server = servers?.[plugin];
      const correct = id === "antigravity" ? server?.serverUrl === mcpUrl : server?.type === "http" && server?.url === mcpUrl;
      if (!correct || Object.keys(servers ?? {}).length !== 1 || server?.command !== undefined) {
        errors.push(`${id} ${mcp}: expected the hosted ${plugin} MCP server at ${mcpUrl}`);
      }
    }
    for (const path of host.marketplaces) {
      const catalog = read(path, id);
      const item = catalog.plugins?.[0];
      const source = id === "codex" ? (item?.source?.source === "local" && item.source.path) : item?.source;
      if (catalog.name !== marketplace || !Array.isArray(catalog.plugins) || catalog.plugins.length !== 1 ||
          item?.name !== plugin || !pointsTo(source, ".") || (item.version !== undefined && item.version !== pkg.version)) {
        errors.push(`${id} ${path}: expected ${plugin}@${marketplace} to install the release root`);
      }
    }
  }
  if (existsSync(join(root, "plugin.json"))) errors.push("plugin.json: use each harness's own manifest");
  function checkHooks(directory: string) {
    for (const file of readdirSync(join(root, directory), { withFileTypes: true })) {
      if ([".git", "node_modules"].includes(file.name)) continue;
      const path = join(directory, file.name);
      if (file.name === "hooks.json" || file.name === "hooks" && file.isDirectory()) errors.push(`${path}: remove plugin hooks`);
      else if (file.isDirectory()) checkHooks(path);
    }
  }
  checkHooks("");
  if (errors.length) throw new Error(errors.join("\n"));
}

if (import.meta.main) {
  try {
    checkManifests(process.argv[2] ?? ".");
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
