import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, test } from "bun:test";
import { Effect, FileSystem, Path } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { buildReleaseTree } from "../../scripts/build-release-tree";
import { extract, hashTree } from "../../evals/extract";

test("an arm uses the skill committed at its ref and rejects pre-plugin history", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "eval-arm-" });
      const repo = path.join(dir, "repo");

      const git = (...args: string[]) =>
        spawner.exitCode(
          ChildProcess.make(
            "git",
            ["-c", "user.email=test@example.test", "-c", "user.name=Test", "-C", repo, ...args],
            { stderr: "inherit" },
          ),
        );

      yield* buildReleaseTree(process.cwd(), repo);
      expect<number>(yield* git("init", "--quiet")).toBe(0);
      expect<number>(yield* git("commit", "-q", "--allow-empty", "-m", "empty")).toBe(0);
      expect<number>(yield* git("add", ".")).toBe(0);
      expect<number>(yield* git("commit", "-q", "-m", "plugin")).toBe(0);
      const file = "skills/composio/SKILL.md";
      const original = yield* fs.readFileString(path.join(repo, file));

      yield* fs.writeFileString(path.join(repo, file), original + "\nUpdated.\n");
      yield* extract(repo, path.join(dir, "before"), "HEAD");
      yield* extract(repo, path.join(dir, "after"));
      expect(yield* fs.readFileString(path.join(dir, "before", file))).toBe(original);
      expect(yield* hashTree(path.join(dir, "before"))).not.toBe(yield* hashTree(path.join(dir, "after")));
      const missing = path.join(dir, "missing");

      expect(yield* Effect.isSuccess(extract(repo, missing, "HEAD^"))).toBeFalse();
      expect(yield* fs.exists(missing)).toBeFalse();
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));
