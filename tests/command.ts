import { runCommand } from "../scripts/lib/command";

export const runScript = (cwd: string, script: string, args: string[] = []) =>
  runCommand(process.execPath, [script, ...args], { cwd });
