import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function validName(name: string) {
  return name.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name);
}

if (import.meta.main) {
  const [name, ...extra] = process.argv.slice(2);
  if (!name || extra.length || !validName(name)) {
    console.error("Usage: bun run new:skill <name>. Use up to 64 lowercase letters, digits and single hyphens.");
    process.exit(1);
  }
  const directory = join("skills", name);
  mkdirSync("skills", { recursive: true });
  try {
    mkdirSync(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    console.error(`${directory} already exists. Choose a new name or edit the existing skill.`);
    process.exit(1);
  }
  const path = join(directory, "SKILL.md");
  writeFileSync(path, `---\nname: ${name}\ndescription: Describe what this skill does and when to use it.\n---\n\n# ${name}\n\nWrite the steps for completing the task here.\n`, { flag: "wx" });
  console.log(`Created ${path}`);
}
