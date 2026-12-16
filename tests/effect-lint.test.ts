import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, it } from "@voila.dev/effect-bun-test";
import { Effect, FileSystem, Path, Schema } from "effect";
import { runCommand } from "../scripts/lib/command.ts";

const lintOutput = Schema.fromJsonString(
  Schema.Struct({
    diagnostics: Schema.Array(Schema.Struct({ code: Schema.String })),
  }),
);

it.live(
  "the repository config checks shared, runner, and test lint rules",
  Effect.fnUntraced(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = path.resolve(import.meta.dir, "..");
    const temp = yield* fs.makeTempDirectoryScoped({ prefix: "composio-effect-lint-" });
    const cwd = yield* fs.realPath(temp);
    const config = path.join(cwd, ".oxlintrc.json");

    yield* fs.symlink(path.join(root, "node_modules"), path.join(cwd, "node_modules"));
    yield* fs.symlink(path.join(root, "tools"), path.join(cwd, "tools"));
    yield* fs.copyFile(path.join(root, ".oxlintrc.json"), config);

    const lint = Effect.fnUntraced(function* (filename: string, source: string) {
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

        export class Client extends Context.Service<Client, {}>()("Client") {
          static make = Effect.gen(function* () {
            yield* load.pipe(Effect.orDie);
            return {};
          });
        }

        export const result = load.pipe(Effect.mapError(() => new Failed()));
        export const property = Reflect.get({ name: "demo" }, "name");

        export function isExpected(error: { _tag: string }) {
          return error._tag === "Expected";
        }
      `;

    yield* Effect.forEach(
      ["src/lint-fixture.ts", "scripts/lint-fixture.ts", "evals/lint-fixture.ts"],
      Effect.fnUntraced(function* (file) {
        expect(yield* lint(file, effectSource)).toEqual({
          status: 1,
          rules: expect.arrayContaining([
            "composio-effect(require-cause-when-narrowing)",
            "composio-effect(no-ordie-in-service-construction)",
            "anti-slop(no-reflect-get)",
            "anti-slop-effect(no-manual-tag-comparison)",
          ]),
        });
      }),
      { discard: true },
    );

    const syntaxRule = "eslint-js(no-restricted-syntax)";
    const testDiagnostics = yield* lint("tests/lint-fixture.ts", effectSource);

    expect(testDiagnostics.status).toBe(1);
    expect([...testDiagnostics.rules].sort()).toEqual(["anti-slop(no-reflect-get)", syntaxRule]);

    const manualRunSource = `
        import { Effect } from "effect";

        export const program = Effect["gen"](function* () {});
        export const result = Effect.runPromise(program);
      `;

    expect(yield* lint("fixtures/manual-run.spec.ts", manualRunSource)).toEqual({
      status: 1,
      rules: [syntaxRule, syntaxRule],
    });

    const effectTestSource = `
        import { it } from "@voila.dev/effect-bun-test";
        import { Effect } from "effect";

        export const fixture = ${JSON.stringify(manualRunSource)};
        it.effect("runs the effect", Effect.fnUntraced(function* () {
          yield* Effect.void;
        }));
      `;

    expect(yield* lint("tests/effect-fixture.test.ts", effectTestSource)).toEqual({
      status: 0,
      rules: [],
    });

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
        import { String as Str } from "effect";
        export function respond(enabled: boolean) {
          const label = enabled ? "ready" : "pending";

          const response = Str.concat("Status ")(label);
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

    const restrictedUtil = yield* lint(
      "src/util-fixture.ts",
      `import { parseArgs } from "node:util";\n\nexport const run = parseArgs;\n`,
    );

    expect(restrictedUtil).toEqual({
      status: 1,
      rules: ["eslint(no-restricted-imports)"],
    });
  }, Effect.provide(BunServices.layer)),
  30_000,
);
