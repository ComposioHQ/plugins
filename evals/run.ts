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
      // Scope classification to errors emitted by the process. An agent's answer can mention credentials.
      const diagnostic =
        (result.stderr || "") +
        "\n" +
        output
          .split("\n")
          .filter((line) =>
            /"(?:type|event)"\s*:\s*"(?:error|result|turn\.failed)"/.test(line),
          )
          .join("\n");
      if (
        !invoked &&
        /authentication|not logged in|login required|please (?:run .*login|sign in)|invalid.{0,12}api.?key|unauthorized|401/i.test(
          diagnostic,
        )
      ) {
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
