import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, test } from "bun:test";
import { Effect, FileSystem, Path } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { createCell } from "../../src/harness/cell";
import { codex } from "../../src/harness/codex";
import { installShim } from "../../evals/shim";

test("the shim records calls in the writable eval workspace with a filtered environment", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const cell = yield* createCell(codex);
      const log = yield* installShim(cell);
      const status = yield* spawner.exitCode(
        ChildProcess.make("/bin/sh", ["-c", "composio --version"], {
          cwd: cell.cwd,
          env: { PATH: cell.env.PATH },
        }),
      );

      expect<number>(status).toBe(0);
      expect(path.dirname(log)).toBe(cell.cwd);
      expect(yield* fs.readFileString(log)).toBe("invoked\n");
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));
