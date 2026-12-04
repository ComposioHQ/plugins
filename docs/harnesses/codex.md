# Codex

Version 0.173.0 · 2026-12-04

## Manifest

- Portable packages place the manifest at root `plugin.json` and may use `.codex-plugin/plugin.json` as a compatibility fallback. [Source](https://developers.openai.com/plugins/build/plugins.md)

## Skills

- Portable plugins store skills in the root `skills/` directory with each skill under `skills/<skill-name>/SKILL.md`. [Source](https://developers.openai.com/plugins/build/plugins.md)

## MCP

- Plugins declare portable MCP servers in root `mcp.json` under `mcpServers`. [Source](https://developers.openai.com/plugins/build/plugins.md)

## Hooks

- Codex discovers plugin hooks in `hooks/hooks.json` by default unless an explicit `extensions.com.openai.hooks` value overrides it. [Source](https://developers.openai.com/plugins/build/plugins.md)

## Install and list

- Add the marketplace with `codex plugin marketplace add <source>`, install with `codex plugin add <plugin>@<marketplace>`, and inspect the catalog with `codex plugin list --json`. [Source](https://developers.openai.com/codex/cli/reference.md)

## Configuration

- Codex uses `$CODEX_HOME/config.toml` as a user configuration file that `--ignore-user-config` skips. [Source](https://developers.openai.com/codex/noninteractive.md)

## Headless mode

- Run `codex exec --json "<task>"` to emit JSON Lines events to stdout. [Source](https://developers.openai.com/codex/noninteractive.md)

## Naming

- Use a stable kebab-case plugin `name` because hosts use it as the plugin identifier and component namespace. [Source](https://developers.openai.com/plugins/build/plugins.md)

## Verified on binary

- With a fresh HOME and CODEX_HOME, `codex plugin marketplace add <root>` and `codex plugin add composio@composio-plugins` installed the plugin. An initialized stdio app-server returned one enabled `composio:composio` from `skills/list`. [Source](https://developers.openai.com/plugins/build/plugins.md)
- A unique HTTP server declared through `mcpServers: "./.codex-plugin/servers.json"` in the compatibility manifest appeared in the app-server's `plugin/read` response. The referenced JSON uses a top-level `mcpServers` object. [Source](https://developers.openai.com/plugins/build/plugins.md)
