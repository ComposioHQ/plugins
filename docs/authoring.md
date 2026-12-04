# Add or edit a skill

From the repository root, run `bun run new:skill my-skill`. To edit an existing skill, open its `skills/<name>/SKILL.md` directly.

1. Keep the generated `name` and replace the `description` with what the skill does and when someone would use it.
2. In the body, write the steps the agent should follow. Keep the entry at or below 8,000 bytes. Put longer examples in a file such as `references/example.md` inside the skill folder and link to it with a relative Markdown link.
3. Run `bun run lint:skills`. Each message names the file and explains the fix.

The same Markdown files ship to every supported harness.
