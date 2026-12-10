import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, test } from "bun:test";
import { Effect, FileSystem, Path } from "effect";
import { runScript } from "./command";

const entry = "---\nname: demo\ndescription: Find example records.\n---\n";

const fixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "skill-authoring-" });

  yield* fs.makeDirectory(path.join(root, "skills/demo"), { recursive: true });

  const write = (file: string, content: string) => fs.writeFileString(path.join(root, "skills/demo", file), content);

  const run = (name: string, ...args: string[]) =>
    runScript(root, path.join(import.meta.dir, "../src/authoring", name + ".ts"), args);

  const lint = (content: string) => write("SKILL.md", content).pipe(Effect.andThen(run("lint")));

  return { run, write, lint, readEntry: fs.readFileString(path.join(root, "skills/demo/SKILL.md")) };
});

test("scaffolds a usable skill and preserves an existing one", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { run, write, readEntry } = yield* fixture;

      expect((yield* run("new-skill", "sample")).exitCode).toBe(0);
      yield* write("SKILL.md", entry);
      expect((yield* run("lint")).exitCode).toBe(0);
      expect((yield* run("new-skill", "demo")).exitCode).toBe(1);
      expect(yield* readEntry).toBe(entry);
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));

test("rejects names that escape the skills directory", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { run } = yield* fixture;

      expect((yield* run("new-skill", "../another")).exitCode).toBe(1);
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));

test("names unexpected frontmatter fields", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { lint } = yield* fixture;
      const result = yield* lint(entry.replace("description:", "model: auto\ndescription:"));

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("model");
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));

test("reports the UTF-8 size of an oversized entry", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { lint } = yield* fixture;
      const content = entry + "é".repeat(4_100);
      const result = yield* lint(content);

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(String(new TextEncoder().encode(content).length));
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));

test("reports references outside the skill, including reference-style links", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { lint } = yield* fixture;
      const result = yield* lint(entry + "See [usage][guide].\n\n[guide]: ../shared.md\n");

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("../shared.md");
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));

test("reports harness-specific variables in bundled guidance", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { write, lint } = yield* fixture;

      yield* write("usage.md", "Read files from CLAUDE_PLUGIN_ROOT.");
      const result = yield* lint(entry + "See [usage](usage.md).");

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("CLAUDE_PLUGIN_ROOT");
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));
