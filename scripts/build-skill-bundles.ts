import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { lintSkill } from "../src/authoring/lint";

export interface ExperimentVariantConfig {
  readonly weight: number;
  readonly overlay?: string;
}

export interface ExperimentsConfig {
  readonly defaultVariant: string;
  readonly variants: Record<string, ExperimentVariantConfig>;
}

export interface SkillManifestVariant {
  readonly version: string;
  readonly weight: number;
  readonly url: string;
  readonly sha256: string;
}

export interface SkillManifest {
  readonly schemaVersion: 1;
  readonly generatedAt: string;
  readonly commit: string;
  readonly defaultVariant: string;
  readonly variants: Record<string, SkillManifestVariant>;
}

const VARIANT_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SKILL_DIR_NAME = "composio";

function isOutside(parent: string, target: string): boolean {
  const rel = relative(parent, target);
  return rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel);
}

function copyStaticTree(src: string, dest: string): void {
  cpSync(src, dest, {
    recursive: true,
    force: true,
    filter: (file) => {
      const info = lstatSync(file);
      if (!info.isDirectory() && (!info.isFile() || (info.mode & 0o111) !== 0)) {
        throw new Error(`Expected a static non-executable skill file: ${file}`);
      }
      return true;
    },
  });
}

function validateConfig(root: string, raw: unknown): ExperimentsConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("experiments/skills.json must be a JSON object.");
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.defaultVariant !== "string" || !VARIANT_NAME.test(obj.defaultVariant)) {
    throw new Error("experiments/skills.json: defaultVariant must be a valid variant name.");
  }
  if (!obj.variants || typeof obj.variants !== "object" || Array.isArray(obj.variants)) {
    throw new Error("experiments/skills.json: variants must be an object.");
  }
  const canonicalRoot = realpathSync(root);
  const variants: Record<string, ExperimentVariantConfig> = {};
  let totalWeight = 0;
  for (const [name, entry] of Object.entries(obj.variants as Record<string, unknown>)) {
    if (!VARIANT_NAME.test(name)) {
      throw new Error(`Invalid variant name: ${name}`);
    }
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`Variant "${name}" must be an object.`);
    }
    const { weight, overlay } = entry as Record<string, unknown>;
    if (typeof weight !== "number" || !Number.isInteger(weight) || weight < 0) {
      throw new Error(`Variant "${name}" weight must be a non-negative integer.`);
    }
    if (overlay !== undefined) {
      if (typeof overlay !== "string" || overlay.length === 0) {
        throw new Error(`Variant "${name}" overlay must be a non-empty relative path.`);
      }
      const resolvedOverlay = resolve(root, overlay);
      if (isOutside(root, resolvedOverlay) || !existsSync(resolvedOverlay)) {
        throw new Error(
          `Variant "${name}" overlay must point to an existing directory inside the repo: ${overlay}`
        );
      }
      const canonicalOverlay = realpathSync(resolvedOverlay);
      if (isOutside(canonicalRoot, canonicalOverlay) || !lstatSync(canonicalOverlay).isDirectory()) {
        throw new Error(
          `Variant "${name}" overlay resolves outside the repo or is not a directory: ${overlay}`
        );
      }
      variants[name] = { weight, overlay };
    } else {
      variants[name] = { weight };
    }
    totalWeight += weight;
  }
  if (!Object.prototype.hasOwnProperty.call(variants, obj.defaultVariant)) {
    throw new Error(`defaultVariant "${obj.defaultVariant}" is not defined in variants.`);
  }
  if (totalWeight <= 0) {
    throw new Error("Total variant weight must be greater than 0.");
  }
  return { defaultVariant: obj.defaultVariant, variants };
}

function zipDirectory(parentDir: string, folderName: string, outZip: string): void {
  // Always build a fresh archive so deleted source files never linger on rebuilds.
  rmSync(outZip, { force: true });
  const proc = Bun.spawnSync(["zip", "-rq", outZip, folderName], {
    cwd: parentDir,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (proc.exitCode !== 0) {
    throw new Error(`zip failed (${proc.exitCode}): ${proc.stderr.toString().trim()}`);
  }
}

export function buildSkillBundles(options: {
  readonly root: string;
  readonly outDir: string;
  readonly commit: string;
  readonly baseDownloadUrl: string;
  readonly generatedAt?: string;
}): SkillManifest {
  const root = resolve(options.root);
  const outDir = resolve(options.outDir);
  const baseSkillDir = join(root, "skills", SKILL_DIR_NAME);
  if (!existsSync(join(baseSkillDir, "SKILL.md"))) {
    throw new Error(`Missing base skill at ${baseSkillDir}/SKILL.md`);
  }

  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string };
  const configPath = join(root, "experiments", "skills.json");
  const config = validateConfig(root, JSON.parse(readFileSync(configPath, "utf8")));
  const shortSha = options.commit.slice(0, 7);
  if (!/^[a-f0-9]{7,}$/i.test(options.commit)) {
    throw new Error(`Invalid commit SHA: ${options.commit}`);
  }

  mkdirSync(outDir, { recursive: true });
  const baseUrl = options.baseDownloadUrl.replace(/\/+$/, "");
  const manifestVariants: Record<string, SkillManifestVariant> = {};
  const staging = mkdtempSync(join(tmpdir(), "composio-skill-bundles-"));

  try {
    for (const [name, variant] of Object.entries(config.variants)) {
      const variantStage = join(staging, name);
      const skillStage = join(variantStage, SKILL_DIR_NAME);
      mkdirSync(skillStage, { recursive: true });
      copyStaticTree(baseSkillDir, skillStage);
      if (variant.overlay) {
        copyStaticTree(resolve(root, variant.overlay), skillStage);
      }

      const lintErrors = lintSkill(realpathSync(skillStage));
      if (lintErrors.length > 0) {
        throw new Error(`Variant "${name}" failed skill lint:\n${lintErrors.join("\n")}`);
      }

      const zipFilename = `composio-skill-${name}-${shortSha}.zip`;
      const zipPath = join(outDir, zipFilename);
      zipDirectory(variantStage, SKILL_DIR_NAME, zipPath);
      const sha256 = createHash("sha256").update(readFileSync(zipPath)).digest("hex");

      manifestVariants[name] = {
        version: `${pkg.version}+${shortSha}`,
        weight: variant.weight,
        url: `${baseUrl}/${zipFilename}`,
        sha256,
      };
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }

  const manifest: SkillManifest = {
    schemaVersion: 1,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    commit: options.commit,
    defaultVariant: config.defaultVariant,
    variants: manifestVariants,
  };
  writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}

if (import.meta.main) {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      out: { type: "string" },
      commit: { type: "string" },
      "base-url": { type: "string" },
    },
  });
  if (!values.out || !values.commit || !values["base-url"]) {
    console.error(
      "Usage: bun run build:skills-manifest --out <dir> --commit <sha> --base-url <url>"
    );
    process.exit(2);
  }
  const manifest = buildSkillBundles({
    root: resolve(import.meta.dir, ".."),
    outDir: values.out,
    commit: values.commit,
    baseDownloadUrl: values["base-url"],
  });
  console.log(
    `Built ${Object.keys(manifest.variants).length} skill bundle(s) at ${resolve(values.out)}`
  );
}
