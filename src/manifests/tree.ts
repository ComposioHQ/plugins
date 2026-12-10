import type { PlatformError } from "effect";
import { Effect, FileSystem, Path, Schema } from "effect";
import { plugin } from "../harness/plugin";

export const manifestFields = {
  name: Schema.optionalKey(Schema.String),
  version: Schema.optionalKey(Schema.String),
  hooks: Schema.optionalKey(Schema.Unknown),
};

export const openManifestTree = (directory: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.realPath(directory);
    const diagnostics: string[] = [];

    const report = (location: string, message: string) => {
      diagnostics.push(`${location}: ${message}`);
    };

    const read = <A>(file: string, host: string, decode: (text: string) => Effect.Effect<A, Schema.SchemaError>) =>
      fs.readFileString(path.join(root, file)).pipe(
        Effect.flatMap(decode),
        Effect.tapError((error) => Effect.sync(() => report(`${host} ${file}`, error.message))),
        Effect.option,
      );

    const pointsTo = (reference: string | undefined, expected: string) =>
      Effect.gen(function* () {
        if (!reference || (!reference.startsWith("./") && reference !== expected)) return false;

        const target = path.resolve(root, reference);
        const canonical = path.resolve(root, expected);

        return target === canonical && (yield* fs.exists(target)) && (yield* fs.realPath(target)) === canonical;
      });

    const hasSharedSkills = (declared: readonly (string | undefined)[] | undefined, registered: string) =>
      Effect.gen(function* () {
        return (
          declared?.length === 1 && (yield* pointsTo(declared[0], "skills")) && (yield* pointsTo(registered, "skills"))
        );
      });

    const checkSkills = Effect.gen(function* () {
      const skills = path.join(root, "skills");

      if (!(yield* fs.exists(path.join(skills, plugin, "SKILL.md")))) {
        report(`skills/${plugin}/SKILL.md`, "routing skill is missing");
      }

      if (!(yield* fs.exists(skills)) || (yield* fs.stat(skills)).type !== "Directory") return;

      for (const entry of yield* fs.readDirectoryEntries(skills)) {
        if (entry.type !== "Directory" || !(yield* fs.exists(path.join(skills, entry.name, "SKILL.md")))) {
          report(`skills/${entry.name}`, "expected a skill directory containing SKILL.md");
        }
      }
    });

    const checkHooks = (directory: string): Effect.Effect<void, PlatformError.PlatformError> =>
      Effect.gen(function* () {
        for (const entry of yield* fs.readDirectoryEntries(path.join(root, directory))) {
          if (entry.name === ".git" || entry.name === "node_modules") continue;

          const file = path.join(directory, entry.name);

          if (entry.name === "hooks.json" || (entry.name === "hooks" && entry.type === "Directory")) {
            report(file, "remove plugin hooks");
          } else if (entry.type === "Directory") {
            yield* checkHooks(file);
          }
        }
      });

    const checkPluginFiles = Effect.gen(function* () {
      if (yield* fs.exists(path.join(root, "plugin.json"))) report("plugin.json", "use each harness's own manifest");

      yield* checkHooks("");
    });

    return { diagnostics, report, read, pointsTo, hasSharedSkills, checkSkills, checkPluginFiles };
  });

export type ManifestTree = Effect.Success<ReturnType<typeof openManifestTree>>;
