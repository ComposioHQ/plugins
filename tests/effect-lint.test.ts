import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, test } from "bun:test";
import { Effect, FileSystem, Path, Schema } from "effect";
import { runCommand } from "../scripts/lib/command.ts";

const lintOutput = Schema.fromJsonString(
  Schema.Struct({
    diagnostics: Schema.Array(Schema.Struct({ code: Schema.String })),
  }),
);

test("the repository config scopes runner rules and checks statement spacing", () =>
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

      const lint = (filename: string, source: string) =>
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
            rules: output.diagnostics.map(({ code }) => code),
          };
        });

      const effectSource = `
        import { Context, Effect } from "effect";

        class Client extends Context.Service<Client, {}>()("Client") {
          static make = Effect.gen(function* () {
            yield* load.pipe(Effect.orDie);
            return {};
          });
        }

        const result = load.pipe(Effect.mapError(() => new Failed()));
      `;

      for (const file of ["src/lint-fixture.ts", "scripts/lint-fixture.ts", "evals/lint-fixture.ts"]) {
        expect(yield* lint(file, effectSource)).toEqual({
          status: 1,
          rules: expect.arrayContaining([
            "composio-effect(require-cause-when-narrowing)",
            "composio-effect(no-ordie-in-service-construction)",
          ]),
        });
      }

      expect(
        (yield* lint("tests/lint-fixture.ts", effectSource)).rules.filter((code) =>
          code.startsWith("composio-effect("),
        ),
      ).toEqual([]);

      const conditionalSource = `
        export async function respond(enabled: boolean, cached: boolean) {
          return enabled ? (cached ? "cached" : "ready") : await Promise.resolve("pending");
        }

        export function* run(enabled: boolean, task: Generator<never, string>) {
          return enabled ? yield* task : "skipped";
        }
      `;
      const conditionalDiagnostics = yield* lint("src/conditional-fixture.ts", conditionalSource);

      expect(conditionalDiagnostics.status).toBe(1);
      expect([...conditionalDiagnostics.rules].sort()).toEqual([
        "eslint(no-nested-ternary)",
        "eslint-js(no-restricted-syntax)",
        "eslint-js(no-restricted-syntax)",
      ]);
      expect(yield* lint("tests/conditional-fixture.ts", conditionalSource)).toEqual({ status: 0, rules: [] });

      const allowedSource = `
        export function respond(enabled: boolean, task: () => Promise<string>) {
          const label = enabled ? "ready" : "pending";
          const callback = enabled ? async () => await task() : async () => label;

          return callback;
        }
      `;

      expect(yield* lint("src/allowed-fixture.ts", allowedSource)).toEqual({ status: 0, rules: [] });

      const spacingSource = `
        import { format } from "node:util";
        export function respond(enabled: boolean) {
          const label = enabled ? "ready" : "pending";

          const response = format("Status %s", label);
          const getResponse = () => response;
          const describe = function () { return getResponse(); };
          const result = describe();
          return result;
        }
      `;
      const spacingRule = "stylistic(padding-line-between-statements)";
      const spacingDiagnostics = yield* lint("src/spacing-fixture.ts", spacingSource);

      expect(spacingDiagnostics.status).toBe(1);
      expect(spacingDiagnostics.rules).toHaveLength(6);
      expect(spacingDiagnostics.rules.every((code) => code === spacingRule)).toBe(true);
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));
