import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, test } from "bun:test";
import { Effect, FileSystem, Path } from "effect";
import { ChildProcess } from "effect/process";
import { userInfo } from "node:os";
import { claude } from "../src/harness/claude";
import { createCell } from "../src/harness/cell";
import { installAndList } from "../src/harness/install";
import { pi } from "../src/harness/pi";
import { harnesses } from "../src/harness/registry";
import { capture } from "../src/process";

test("cells have independent homes and working directories and are removed when their scope closes", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const roots = yield* Effect.scoped(
        Effect.gen(function* () {
          const first = yield* createCell(claude);

          yield* fs.writeFileString(path.join(first.home, "previous"), "1");
          const second = yield* createCell(claude);

          expect(second.cwd).not.toBe(first.cwd);
          expect(yield* fs.exists(path.join(second.home, "previous"))).toBe(false);
          return [first.root, second.root];
        }),
      );

      for (const root of roots) {
        expect(yield* fs.exists(root)).toBe(false);
      }
    }).pipe(Effect.provide(BunServices.layer)),
  ));

test("Claude cells on macOS keep the real HOME for Keychain while isolating config and XDG dirs", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const claudeCell = yield* createCell(claude);
      const piCell = yield* createCell(pi);

      expect(piCell.env.HOME).toBe(piCell.home);
      expect(claudeCell.env[claude.configEnv]?.startsWith(claudeCell.home)).toBe(true);
      expect(claudeCell.env.XDG_CONFIG_HOME.startsWith(claudeCell.home)).toBe(true);
      expect(claudeCell.env.XDG_DATA_HOME.startsWith(claudeCell.home)).toBe(true);
      expect(claudeCell.env.XDG_STATE_HOME.startsWith(claudeCell.home)).toBe(true);
      expect(claudeCell.env.XDG_CACHE_HOME.startsWith(claudeCell.home)).toBe(true);

      if (process.platform === "darwin") {
        expect(claudeCell.env.HOME).toBe(userInfo().homedir);

        const keychain = yield* capture(
          ChildProcess.make("/usr/bin/security", ["default-keychain", "-d", "user"], {
            cwd: claudeCell.cwd,
            env: claudeCell.env,
            stdin: "ignore",
          }),
        );

        expect<number>(keychain.exitCode).toBe(0);
      } else {
        expect(claudeCell.env.HOME).toBe(claudeCell.home);
      }
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));

test("each harness uses its native installation commands", () => {
  expect(harnesses.map((host) => host.installCommands("/source"))).toEqual([
    [
      ["plugin", "marketplace", "add", "/source"],
      ["plugin", "install", "composio@composio-plugins"],
    ],
    [
      ["plugin", "marketplace", "add", "/source"],
      ["plugin", "add", "composio@composio-plugins"],
    ],
    [["install", "/source"]],
    [["plugin", "install", "/source"]],
    [["plugin", "install", "/source", "--trust"]],
  ]);
});

test("an absent binary and a version mismatch give different blocked reasons", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const cell = yield* createCell(claude);

      expect(yield* installAndList(claude, "/source", cell, cell.binDir)).toMatchObject({
        status: "blocked",
        reason: "host-not-installed",
      });
      const bin = path.join(cell.binDir, "claude");

      yield* fs.writeFileString(bin, "#!/bin/sh\necho '0.0.1'\n");
      yield* fs.chmod(bin, 0o755);
      expect(yield* installAndList(claude, "/source", cell, cell.binDir)).toMatchObject({
        status: "blocked",
        reason: "host-version-mismatch",
      });
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));

test("missing skills report the actual listing even if the plugin name matches", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const cell = yield* createCell(claude);
      const bin = path.join(cell.binDir, "claude");

      yield* fs.writeFileString(
        bin,
        `#!/bin/sh
case "$1 $2" in
  '--version ') echo '2.1.336 (Claude Code)' ;;
  'plugin details') printf 'Source: composio@composio-plugins\\n  Skills (1)  unrelated\\n' ;;
esac
`,
      );
      yield* fs.chmod(bin, 0o755);
      const result = yield* installAndList(claude, "/source", cell, cell.binDir);

      expect(result).toMatchObject({
        status: "failed",
        reason: "skill-count-mismatch",
        detail: expect.stringContaining("Skills (1)  unrelated"),
      });
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));

test("pi finds its probe response among other output lines and refuses output without one", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const cell = yield* createCell(pi);

      const listing = (detail: string) => pi.listSkills({ binary: "pi", cell, run: () => Effect.succeed(detail) });

      const response = JSON.stringify({
        id: "probe",
        type: "response",
        success: true,
        data: {
          commands: [
            { name: "skill:composio", source: "skill", sourceInfo: { origin: "package" } },
            { name: "skill:local", source: "skill", sourceInfo: { origin: "user" } },
          ],
        },
      });

      expect((yield* listing("Loading extensions\n" + response + "\n")).names).toEqual(["skill:composio"]);
      expect(yield* Effect.flip(listing("Loading extensions\n"))).toMatchObject({ _tag: "HarnessInstallError" });
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ));
