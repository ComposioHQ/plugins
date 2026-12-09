import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { validName } from "./new-skill";

function frontmatter(text: string, name: string): string[] {
  const block = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!block) return ["Start the file with name and description between two lines containing ---."];
  let fields: unknown;
  try {
    fields = Bun.YAML.parse(block[1]);
  } catch {
    return ["Fix the YAML in the frontmatter."];
  }
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
    return ["Set name and description in the frontmatter."];
  }
  const values = fields as Record<string, unknown>;
  const errors = Object.keys(values).filter(key => key !== "name" && key !== "description")
    .map(key => `Remove the unsupported frontmatter key "${key}".`);
  if (!validName(name) || values.name !== name) errors.push("Use the same lowercase skill name in the directory and frontmatter.");
  if (typeof values.description !== "string" || !values.description.trim() || values.description.length > 1024) {
    errors.push("Write a description of 1 to 1,024 characters.");
  }
  return errors;
}

function outside(directory: string, path: string) {
  const subpath = relative(directory, path);
  return subpath === ".." || subpath.startsWith(".." + sep) || isAbsolute(subpath);
}

export function lintSkill(directory: string) {
  const entry = join(directory, "SKILL.md");
  const errors: string[] = [];
  if (!existsSync(entry)) return [`${entry}: Add a SKILL.md entry point.`];
  const files = new Bun.Glob("**/*.md").scanSync({ cwd: directory, dot: true });
  for (const file of files) {
    const path = join(directory, file);
    const report = (problem: string) => errors.push(`${relative(process.cwd(), path)}: ${problem}`);
    if (outside(directory, realpathSync(path))) {
      report("Move this file inside the skill directory.");
      continue;
    }
    const bytes = readFileSync(path);
    const text = bytes.toString("utf8");
    if (path === entry) {
      if (bytes.length > 8000) report(`This file is ${bytes.length} bytes. Move details into references/ to stay within 8000 bytes.`);
      frontmatter(text, basename(directory)).forEach(report);
    }
    for (const variable of new Set(text.match(/\b(?:CLAUDE|CODEX|GROK|ANTIGRAVITY|OPENCODE|PI)_[A-Z][A-Z0-9_]*\b/g))) {
      report(`Remove the harness-specific variable ${variable}. Use a relative skill reference.`);
    }
    function checkReference(target: string) {
      if (/^(?:https?:\/\/|mailto:|#)/i.test(target)) return;
      let local: string;
      try {
        local = decodeURIComponent(target.split(/[?#]/, 1)[0]);
      } catch {
        report(`Fix the encoding in "${target}".`);
        return;
      }
      if (!local) return;
      const targetPath = resolve(dirname(path), local);
      if (/^(?:~\/|file:)/i.test(local) || isAbsolute(local) || outside(directory, targetPath)) {
        report(`Move "${target}" inside this skill and use a relative link.`);
      } else if (!existsSync(targetPath)) {
        report(`Add the missing file or correct the link "${target}".`);
      } else if (outside(directory, realpathSync(targetPath))) {
        report(`Move the target of "${target}" inside this skill.`);
      }
    }
    Bun.markdown.render(text, {
      link: (_, { href }) => { checkReference(href); return null; },
      image: (_, { src }) => { checkReference(src); return null; },
      codespan: value => {
        if (/^(?:\.\.\/|~\/|\/)[^\s]+\.(?:md|json|ya?ml|txt|toml)$/i.test(value)) checkReference(value);
        return null;
      },
    });
  }
  return errors;
}

if (import.meta.main) {
  const root = realpathSync("skills");
  const errors = readdirSync(root, { withFileTypes: true })
    .filter(item => item.isDirectory() || item.isSymbolicLink())
    .flatMap(item => {
      const path = join(root, item.name);
      return item.isSymbolicLink() ? [`${path}: Keep the skill directory inside skills/.`] : lintSkill(path);
    });
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exit(1);
  }
}
