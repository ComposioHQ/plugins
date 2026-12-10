import { antigravity } from "./antigravity";
import { claude } from "./claude";
import { codex } from "./codex";
import { grok } from "./grok";
import type { Harness } from "./harness";
import { pi } from "./pi";

export const harnesses: readonly Harness[] = [claude, codex, pi, antigravity, grok];
