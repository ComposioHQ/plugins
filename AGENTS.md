# Composio agent plugins

Edit shared skill content in `skills/<name>/`. Give each SKILL.md a name and description and keep its references inside its own directory.

Keep plugin files static. Development commands and evals belong outside the release tree. Use `mise install` and `bun install --frozen-lockfile` for local tooling. Run `bun run typecheck` and the checks for the behavior you change.

Use the development skills in `.agents/skills/` for TypeScript, testing, and Effect v4 patterns. Run `bun run lint:effect-rules` when changing runner code.

Parse, normalize, or refuse external data (files, CLI output, config, environment) where it enters, so downstream code receives required values instead of branching on `undefined`. When a read or decode fails, report it once and skip the checks that depend on it. Put rules that later code relies on, such as a version format, in the Schema. Keep a value optional only when its absence is real domain state, such as a harness without an MCP server, or when one comparison against the expected value already covers both absence and mismatch.
