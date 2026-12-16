import { Schema, type Cause, type Effect, type PlatformError } from "effect";
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner";
import type { PackageManifest } from "../manifests/package";
import type { ManifestTree } from "../manifests/tree";
import type { ProcessOutputLimitExceeded } from "../process";
import type { Cell } from "./cell";
import type { Observation } from "./transcript";

export class HarnessInstallError extends Schema.TaggedError<HarnessInstallError>()("HarnessInstallError", {
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

type CommandError = HarnessInstallError | PlatformError.PlatformError | ProcessOutputLimitExceeded | Cause.TimeoutError;

interface ListingSession {
  readonly binary: string;
  readonly cell: Cell;
  readonly run: (args: readonly string[], input?: string) => Effect.Effect<string, CommandError, ChildProcessSpawner>;
}

interface SkillListing {
  readonly names: readonly string[];
  readonly detail: string;
}

export interface McpConfig {
  readonly file: string;
  readonly url: string;
}

export interface HarnessManifest {
  readonly id: "claude" | "codex" | "pi" | "antigravity" | "grok";
  readonly manifest: string;
  readonly marketplaces: readonly string[];
  readonly skills: string;
  readonly rules: readonly string[];
  readonly mcp: McpConfig | null;
}

export interface Harness extends HarnessManifest {
  readonly binary: string;
  readonly configEnv: string;
  readonly environment?: Readonly<Record<string, string>>;
  readonly credentials: readonly [string, ...string[]];
  installCommands(source: string): readonly (readonly string[])[];
  listSkills(
    session: ListingSession,
  ): Effect.Effect<SkillListing, CommandError | Schema.SchemaError, ChildProcessSpawner>;
  isInstalledSkill(name: string): boolean;
  validationArgs?(tree: string): readonly string[];
  checkManifest(tree: ManifestTree, pkg: PackageManifest): Effect.Effect<void, PlatformError.PlatformError>;
  headlessArgs(prompt: string, model?: string): readonly string[];
  observeRouting(transcript: string): Iterable<Observation>;
  hasCompletedTurn(transcript: string): boolean;
  docsSources(version: string): readonly string[];
}
