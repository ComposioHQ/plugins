# Antigravity

Version 1.5.23 · 2026-12-04

## Manifest

- Antigravity checks `.antigravity-plugin/plugin.json` before root `plugin.json`. [Source](https://antigravity.google/docs/build-plugins.md)

## Skills

- Skills are stored at `skills/<skill-name>/SKILL.md` under the plugin root, and the frontmatter `name` must match the directory name. [Source](https://antigravity.google/docs/build-plugins.md)

## MCP

- Bundled MCP servers are declared in `<plugin-root>/mcp_config.json` using a top-level `mcpServers` object. [Source](https://antigravity.google/docs/build-plugins.md)

## Hooks

- Lifecycle hooks are declared in `<plugin-root>/hooks.json` as named hook groups. [Source](https://antigravity.google/docs/build-plugins.md)

## Install and list

- From a shell, `agy plugin install <path>` installs a plugin and `agy plugin list` lists installed plugins, with `--json` available for machine-readable output. [Source](https://antigravity.google/docs/build-plugins.md)

## Configuration

- Antigravity CLI stores user settings under `~/.gemini/antigravity-cli/settings.json`. [Source](https://antigravity.google/docs/cli/headless.md)

## Headless mode

- The headless JSON command is `agy -p "<prompt>" --output-format json`, which emits one JSON envelope on completion. [Source](https://antigravity.google/docs/cli/headless.md)

## Naming

- Use lowercase kebab-case for the plugin name. Bundled MCP server names use the `<plugin>_<server>` namespace. [Source](https://antigravity.google/docs/build-plugins.md)

## Verified on binary

- In a fresh HOME, `agy plugin install <root>` registered the plugin under `~/.gemini/config/plugins/composio`. The output of `agy plugin list --json` reported one enabled skill and one MCP server. [Source](https://antigravity.google/docs/build-plugins.md)
- Validation recognized `.antigravity-plugin/plugin.json` and root `mcp_config.json` with `serverUrl`. [Source](https://antigravity.google/docs/build-plugins.md)
- After installing a probe skill, `agy -p /digest-probe --output-format stream-json` with GEMINI_API_KEY and no cached login exited with an authentication error before turn one. Headless skill loading remains unverified in a clean home. [Source](https://antigravity.google/docs/cli/headless.md)
- Running `agy plugin validate --strict --json` against the source checkout warned about the development file `AGENTS.md`. The plugin-only tree reported an empty findings array. [Source](https://antigravity.google/docs/build-plugins.md)
