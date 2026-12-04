import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import type { Harness } from "./registry";

export interface Cell {
  root: string;
  home: string;
  cwd: string;
  binDir: string;
  env: Record<string, string>;
  cleanup(): void;
}

export function createCell(host: Harness): Cell {
  const root = mkdtempSync(join(tmpdir(), "composio-cell-"));
  const home = join(root, "home");
  const cwd = join(root, "work");
  const binDir = join(root, "bin");
  const tmp = join(root, "tmp");
  const configDir = host.configEnv === "HOME" ? home : join(home, "host-config");
  for (const path of [cwd, binDir, tmp, configDir]) mkdirSync(path, { recursive: true });
  return {
    root, home, cwd, binDir,
    env: {
      HOME: home,
      PATH: [binDir, "/usr/bin", "/bin"].join(delimiter),
      TMPDIR: tmp,
      XDG_CONFIG_HOME: join(home, ".config"),
      XDG_DATA_HOME: join(home, ".local/share"),
      XDG_STATE_HOME: join(home, ".local/state"),
      XDG_CACHE_HOME: join(home, ".cache"),
      LANG: "en_US.UTF-8",
      GIT_CONFIG_NOSYSTEM: "1",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      [host.configEnv]: configDir,
    },
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}
