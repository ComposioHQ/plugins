import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, test } from "bun:test";
import { Effect, FileSystem, Path } from "effect";
import { applyVariant, decodeVariant } from "../../evals/extract";

test("a variant edits only the copied description", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "variant-" });
      const source = yield* fs.readFileString("skills/composio/SKILL.md");

      yield* fs.copy("skills", path.join(dir, "skills"));
      const variant = yield* decodeVariant('{"skill":"composio","description":"Test description."}');

      yield* applyVariant(dir, variant);
      const installed = yield* fs.readFileString(path.join(dir, "skills/composio/SKILL.md"));

      expect(Bun.YAML.parse(installed.split("---")[1])).toHaveProperty("description", "Test description.");
      expect(yield* fs.readFileString("skills/composio/SKILL.md")).toBe(source);
      expect(installed.split("\n---\n")[1]).toBe(source.split("\n---\n")[1]);
      const absent = yield* decodeVariant('{"skill":"absent","description":"Test."}');
      const error = yield* Effect.flip(applyVariant(dir, absent));

      expect(String(error)).toContain("absent");
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));
