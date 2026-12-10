import { Effect, FileSystem, Path } from "effect";
import type { Harness } from "./registry";

export interface Cell {
  root: string;
  home: string;
  cwd: string;
  binDir: string;
  env: Record<string, string>;
}

export const createCell = (host: Harness) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "composio-cell-" });
    const home = path.join(root, "home");
    const cwd = path.join(root, "work");
    const binDir = path.join(root, "bin");
    const tmp = path.join(root, "tmp");
    const configDir = host.configEnv === "HOME" ? home : path.join(home, "host-config");
    for (const dir of [cwd, binDir, tmp, configDir]) {
      yield* fs.makeDirectory(dir, { recursive: true });
    }
    return {
      root, home, cwd, binDir,
      env: {
        HOME: home,
        PATH: [binDir, "/usr/bin", "/bin"].join(path.sep === "\\" ? ";" : ":"),
        TMPDIR: tmp,
        XDG_CONFIG_HOME: path.join(home, ".config"),
        XDG_DATA_HOME: path.join(home, ".local/share"),
        XDG_STATE_HOME: path.join(home, ".local/state"),
        XDG_CACHE_HOME: path.join(home, ".cache"),
        LANG: "en_US.UTF-8",
        GIT_CONFIG_NOSYSTEM: "1",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
        [host.configEnv]: configDir,
      },
    } satisfies Cell;
  });
