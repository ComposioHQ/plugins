import { Effect } from "effect";
import type { Harness } from "../src/harness/registry";
import { EvalCaseFailed } from "./errors";
import { observations } from "./streams/events";

export type Environment = "cli" | "no-cli";

function hasTriggerEvidence(host: Harness["id"], stream: string) {
  let loaded = false;
  for (const event of observations(host, stream)) {
    if (event === "load") loaded = true;
    if (loaded && (host === "pi" || event === "mcp")) return true;
  }
  return false;
}

export const grade = (host: Harness["id"], environment: Environment, stream: string, invoked: boolean) =>
  Effect.gen(function* () {
    if (environment === "cli" ? !invoked : !hasTriggerEvidence(host, stream))
      return yield* new EvalCaseFailed({ message: "no-trigger-evidence" });
  });

export interface Counts { arm: string; hash?: string; passed: number; completed: number }
export function summarize(rows: Counts[]) {
  const counts = rows.map(row => `${row.arm} ${row.passed}/${row.completed}`).join(", ");
  const baseline = rows[0];
  const comparisons = rows.slice(1).map(row => {
    const pair = `${row.arm} vs ${baseline.arm}`;
    if (row.hash && row.hash === baseline.hash) return pair + " identical content";
    if (!row.completed || !baseline.completed) return pair + " unavailable";
    if (row.completed !== baseline.completed) return pair + " unequal completed counts";
    return pair + ` delta ${row.passed - baseline.passed}/${row.completed}`;
  });
  return [counts,...comparisons].join(" | ");
}
