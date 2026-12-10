import { Console, Effect, FileSystem, Path, PathFilter, Result, Schema } from "effect";
import { validName } from "./new-skill";

class SkillLintError extends Schema.TaggedError<SkillLintError>()("SkillLintError", {
  diagnostics: Schema.Array(Schema.String),
}) {
  override get message() {
    return this.diagnostics.join("\n");
  }
}

const decodeFields = Schema.decodeUnknownResult(Schema.Record(Schema.String, Schema.Unknown));
const validDescription = Schema.is(
  Schema.String.check(
    Schema.isMaxLength(1024),
    Schema.makeFilter((description: string) => description.trim().length > 0),
  ),
);

const frontmatter = (text: string, name: string) =>
  Effect.gen(function* () {
    const block = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);

    if (!block) return ["Start the file with name and description between two lines containing ---."];

    const yaml = yield* Effect.result(
      Effect.try({
        try: () => Bun.YAML.parse(block[1]),
        catch: (cause) => cause,
      }),
    );

    if (Result.isFailure(yaml)) return ["Fix the YAML in the frontmatter."];

    const fields = decodeFields(yaml.success);

    if (Result.isFailure(fields)) return ["Set name and description in the frontmatter."];

    const values = fields.success;
    const errors = Object.keys(values)
      .filter((key) => key !== "name" && key !== "description")
      .map((key) => `Remove the unsupported frontmatter key "${key}".`);

    if (!validName(name) || values.name !== name)
      errors.push("Use the same lowercase skill name in the directory and frontmatter.");

    if (!validDescription(values.description)) errors.push("Write a description of 1 to 1,024 characters.");

    return errors;
  });

function references(text: string) {
  const targets: string[] = [];

  Bun.markdown.render(text, {
    link: (_, { href }) => {
      targets.push(href);
      return null;
    },
    image: (_, { src }) => {
      targets.push(src);
      return null;
    },
    codespan: (value) => {
      if (/^(?:\.\.\/|~\/|\/)[^\s]+\.(?:md|json|ya?ml|txt|toml)$/i.test(value)) targets.push(value);

      return null;
    },
  });
  return targets;
}

export const lintSkill = (directory: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const entry = path.join(directory, "SKILL.md");
    const errors: string[] = [];

    if (!(yield* fs.exists(entry))) return [`${entry}: Add a SKILL.md entry point.`];

    const files = yield* fs.glob(PathFilter.select("**/*.md", { dot: true }), { root: directory });

    function outside(target: string) {
      const subpath = path.relative(directory, target);

      return subpath === ".." || subpath.startsWith(".." + path.sep) || path.isAbsolute(subpath);
    }

    const checkReference = (file: string, target: string) =>
      Effect.gen(function* () {
        if (/^(?:https?:\/\/|mailto:|#)/i.test(target)) return;

        const decoded = yield* Effect.result(
          Effect.try({
            try: () => decodeURIComponent(target.split(/[?#]/, 1)[0]),
            catch: (cause) => cause,
          }),
        );

        if (Result.isFailure(decoded)) return `Fix the encoding in "${target}".`;

        const local = decoded.success;

        if (!local) return;

        const targetPath = path.resolve(path.dirname(file), local);

        if (/^(?:~\/|file:)/i.test(local) || path.isAbsolute(local) || outside(targetPath)) {
          return `Move "${target}" inside this skill and use a relative link.`;
        }

        if (!(yield* fs.exists(targetPath))) return `Add the missing file or correct the link "${target}".`;

        if (outside(yield* fs.realPath(targetPath))) return `Move the target of "${target}" inside this skill.`;
      });

    const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

    for (const file of files) {
      const source = path.join(directory, file);

      if ((yield* fs.lstat(source)).type !== "File") continue;

      const report = (problem: string) => errors.push(`${path.relative(".", source)}: ${problem}`);

      if (outside(yield* fs.realPath(source))) {
        report("Move this file inside the skill directory.");
        continue;
      }

      const bytes = yield* fs.readFile(source);
      const text = decoder.decode(bytes);

      if (source === entry) {
        const diagnostics = yield* frontmatter(text, path.basename(directory));

        diagnostics.forEach(report);
      }

      for (const variable of new Set(
        text.match(/\b(?:CLAUDE|CODEX|GROK|ANTIGRAVITY|OPENCODE|PI)_[A-Z][A-Z0-9_]*\b/g),
      )) {
        report(`Remove the harness-specific variable ${variable}. Use a relative skill reference.`);
      }

      for (const target of references(text)) {
        const problem = yield* checkReference(source, target);

        if (problem) report(problem);
      }
    }

    return errors;
  });

export const checkEntrySize = (directory: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const entry = path.join(directory, "SKILL.md");

    if (!(yield* fs.exists(entry)) || (yield* fs.lstat(entry)).type !== "File") return [];

    const { length } = yield* fs.readFile(entry);

    if (length <= 8000) return [];

    return [
      `${path.relative(".", entry)}: This file is ${length} bytes. Move details into references/ to stay within 8000 bytes.`,
    ];
  });

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.realPath("skills");
  const diagnostics: string[] = [];

  for (const item of yield* fs.readDirectoryEntries(root)) {
    const directory = path.join(root, item.name);

    if (item.type === "SymbolicLink") diagnostics.push(`${directory}: Keep the skill directory inside skills/.`);

    if (item.type === "Directory")
      diagnostics.push(...(yield* lintSkill(directory)), ...(yield* checkEntrySize(directory)));
  }

  if (diagnostics.length) return yield* new SkillLintError({ diagnostics });
});

if (import.meta.main) {
  const BunRuntime = await import("@effect/platform-bun/BunRuntime");
  const BunServices = await import("@effect/platform-bun/BunServices");

  BunRuntime.runMain(
    main.pipe(
      Effect.tapError((error) => Console.error(error.message)),
      Effect.provide(BunServices.layer),
    ),
    { disableErrorReporting: true },
  );
}
