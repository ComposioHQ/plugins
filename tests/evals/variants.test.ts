import { expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyVariant } from "../../evals/extract";
test("a variant edits only the copied description", () => {
  const dir = mkdtempSync(join(tmpdir(), "variant-"));
  const source = readFileSync("skills/composio/SKILL.md", "utf8");
  try {
    cpSync("skills", join(dir, "skills"), { recursive: true });
    applyVariant(dir, { skill: "composio", description: "Test description." });
    const installed = readFileSync(
      join(dir, "skills/composio/SKILL.md"),
      "utf8",
    );
    expect(Bun.YAML.parse(installed.split("---")[1])).toHaveProperty(
      "description",
      "Test description.",
    );
    expect(readFileSync("skills/composio/SKILL.md", "utf8")).toBe(source);
    expect(
      readFileSync(join(dir, "skills/composio/SKILL.md"), "utf8").split(
        "\n---\n",
      )[1],
    ).toBe(source.split("\n---\n")[1]);
    expect(() =>
      applyVariant(dir, { skill: "absent", description: "Test." }),
    ).toThrow("absent");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
