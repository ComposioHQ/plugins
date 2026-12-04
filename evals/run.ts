import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createCell } from "../src/harness/cell";
import { installAndList } from "../src/harness/install";
import type { Harness } from "../src/harness/registry";
import { grade, type Environment } from "./grade";
import { installShim } from "./shim";

export interface Outcome {
  status: "blocked" | "failed" | "passed";
  reason?: string;
}

export function hasAuthenticationError(
  stderr: string,
  stdout: string,
): boolean {
  const auth =
    /\b(?:401|unauthorized|not logged in|login required|authentication (?:failed|required)|invalid (?:api[ _-]?key|token)|please (?:sign in|log in))\b/i;
  if (auth.test(stderr)) return true;
  for (const line of stdout.split("\n")) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (!event || typeof event !== "object") continue;
    const error =
      event.type === "error" || event.type === "turn.failed"
        ? (event.error?.message ?? event.message ?? event.error)
        : event.is_error === true
          ? event.result
          : event.event === "result"
            ? event.result?.error
            : undefined;
    if (typeof error === "string" && auth.test(error)) return true;
  }
  return false;
}

export async function runCell(
  host: Harness,
  source: string,
  environment: Environment,
  prompt: string,
): Promise<Outcome> {
  const credential =
    process.env[host.credential] ||
    (host.id === "codex" ? process.env.OPENAI_API_KEY : undefined);
  if (!credential)
    return {
      status: "blocked",
      reason: "missing-credential " + host.credential,
    };
  const cell = createCell(host);
  try {
    const installed = await installAndList(host, source, cell);
    if (installed.status !== "passed")
      return {
        status: "blocked",
        reason:
          (installed.status === "failed" ? "condition-not-established " : "") +
          installed.reason,
      };
    const log = environment === "cli" ? installShim(cell) : undefined;
    const result = spawnSync(installed.binary, host.headless(prompt), {
      cwd: cell.cwd,
      env: { ...cell.env, [host.credential]: credential },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 120_000,
      killSignal: "SIGKILL",
      maxBuffer: 16 * 1024 * 1024,
    });
    const timedOut =
      (result.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
    const invoked = Boolean(log && existsSync(log));
    if (timedOut) return { status: "failed", reason: "timeout" };
    const output = result.stdout ?? "";
    if (result.error) return { status: "failed", reason: "host-process-error" };
    if (result.status !== 0) {
      if (!invoked && hasAuthenticationError(result.stderr || "", output)) {
        return {
          status: "blocked",
          reason: "host-authentication " + host.credential,
        };
      }
      return { status: "failed", reason: "host-exit " + result.status };
    }
    return grade(host.id, environment, output, invoked, false)
      ? { status: "passed" }
      : { status: "failed", reason: "no-trigger-evidence" };
  } finally {
    cell.cleanup();
  }
}
