import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, test } from "bun:test";
import { Effect, FileSystem, Path, Schema } from "effect";
import { runCommand } from "../scripts/lib/command.ts";

const lintOutput = Schema.fromJsonString(
  Schema.Struct({
    diagnostics: Schema.Array(Schema.Struct({ code: Schema.String })),
  }),
);

test("the repository config enforces both Effect rules on runtime code", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = path.resolve(import.meta.dir, "..");
      const temp = yield* fs.makeTempDirectoryScoped({ prefix: "composio-effect-lint-" });
      const cwd = yield* fs.realPath(temp);
      const config = path.join(cwd, ".oxlintrc.json");
      const rules = "tools/oxlint/effect/index.ts";

      yield* fs.symlink(path.join(root, "node_modules"), path.join(cwd, "node_modules"));
      const original = yield* fs.readFileString(path.join(root, ".oxlintrc.json"));

      yield* fs.writeFileString(config, original.replace("./" + rules, path.join(root, rules)));

      const source = `
      import { Context, Effect } from "effect";
      class Client extends Context.Service<Client, {}>()("Client") {
        static make = Effect.gen(function* () {
          yield* load.pipe(Effect.orDie);
          return {};
        });
      }
      const result = load.pipe(Effect.mapError(() => new Failed()));
    `;
      const lint = (filename: string) =>
        Effect.gen(function* () {
          const file = path.join(cwd, filename);

          yield* fs.makeDirectory(path.dirname(file), { recursive: true });
          yield* fs.writeFileString(file, source);
          const oxlint = path.join(root, "node_modules/oxlint/bin/oxlint");
          const result = yield* runCommand("node", [oxlint, "-c", config, "--format", "json", filename], { cwd });

          expect(result.stderr).toBe("");
          const output = yield* Schema.decodeUnknownEffect(lintOutput)(result.stdout);

          return {
            status: result.exitCode,
            rules: output.diagnostics.map(({ code }) => code).filter((code) => code.startsWith("composio-effect(")),
          };
        });

      for (const file of ["src/lint-fixture.ts", "scripts/lint-fixture.ts", "evals/lint-fixture.ts"]) {
        expect(yield* lint(file)).toEqual({
          status: 1,
          rules: expect.arrayContaining([
            "composio-effect(require-cause-when-narrowing)",
            "composio-effect(no-ordie-in-service-construction)",
          ]),
        });
      }

      expect((yield* lint("tests/lint-fixture.ts")).rules).toEqual([]);
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));
