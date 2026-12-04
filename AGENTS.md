# Composio agent plugins

Edit shared skill content in `skills/<name>/`. Give each SKILL.md a name and description and keep its references inside its own directory.

Keep plugin files static. Development commands and evals belong outside the release tree. Use `mise install` and `bun install --frozen-lockfile` for local tooling. Run `bun run typecheck` and the checks for the behavior you change.
