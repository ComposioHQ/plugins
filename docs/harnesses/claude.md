# Claude

Version 2.1.336 · 2026-12-04

## Manifest

- The optional manifest lives at `.claude-plugin/plugin.json`. Component directories such as `skills/` live at the plugin root. [Source](https://code.claude.com/docs/en/plugins-reference.md)

## Skills

- Skills default to `skills/`, with one `<name>/SKILL.md` per skill, and a manifest `skills` path adds to that default scan. [Source](https://code.claude.com/docs/en/plugins-reference.md)

## MCP

- A plugin can package MCP servers in `.mcp.json` at its root or declare them with the manifest `mcpServers` field as JSON files, bundles, or inline configs. [Source](https://code.claude.com/docs/en/plugins-reference.md)

## Hooks

- Hooks default to `hooks/hooks.json`, and a manifest `hooks` value can add a JSON file, inline hooks, or an array that Claude Code merges with that default. [Source](https://code.claude.com/docs/en/plugins-reference.md)

## Install and list

- `claude plugin install <plugin>` and `claude plugin list` run from the shell outside a session, and both support `--json` for scripted output. [Source](https://code.claude.com/docs/en/plugins/cli-reference.md)

## Configuration

- Set `CLAUDE_CONFIG_DIR` to choose the Claude Code configuration directory. [Source](https://code.claude.com/docs/en/env-vars.md)

## Headless mode

- The headless JSON command is `claude -p "Summarize this project" --output-format json`. [Source](https://code.claude.com/docs/en/headless.md)

## Naming

- A plugin `name` must be non-empty kebab-case with no spaces, `@`, `:`, path separators, control characters, or bidirectional-formatting characters, and components are namespaced under it. [Source](https://code.claude.com/docs/en/plugins-reference.md)

## Verified on binary

- With a fresh HOME and CLAUDE_CONFIG_DIR, `claude plugin marketplace add <root>`, `claude plugin install composio@composio-plugins`, and `claude plugin details composio@composio-plugins` reported one Composio skill. [Source](https://code.claude.com/docs/en/plugins/cli-reference.md)
- Sending an initialize control request to `claude -p --input-format stream-json --output-format stream-json --verbose --no-session-persistence` returned the command `composio:composio` before a model turn. [Source](https://code.claude.com/docs/en/plugins/cli-reference.md)
