import { Effect, FileSystem, Path } from "effect";
import { userInfo } from "node:os";
import type { Harness } from "./harness";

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
    // Claude Code reads the login keychain from ~/Library/Keychains on macOS.
    const envHome = host.id === "claude" && process.platform === "darwin" ? userInfo().homedir : home;

    for (const dir of [cwd, binDir, tmp, configDir]) {
      yield* fs.makeDirectory(dir, { recursive: true });
    }

    const cell: Cell = {
      root,
      home,
      cwd,
      binDir,
      env: {
        HOME: envHome,
        PATH: [binDir, "/usr/bin", "/bin"].join(path.sep === "\\" ? ";" : ":"),
        TMPDIR: tmp,
        XDG_CONFIG_HOME: path.join(home, ".config"),
        XDG_DATA_HOME: path.join(home, ".local/share"),
        XDG_STATE_HOME: path.join(home, ".local/state"),
        XDG_CACHE_HOME: path.join(home, ".cache"),
        LANG: "en_US.UTF-8",
        GIT_CONFIG_NOSYSTEM: "1",
        ...host.environment,
        [host.configEnv]: configDir,
      },
    };

    return cell;
  });
