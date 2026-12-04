# OpenCode

Version 2.4.4 · 2026-12-04

## Manifest

- Plugins are declared in the `opencode.json(c)` manifest under the `plugins` array, with relative paths resolved from that config file. [Source](https://opencode.ai/docs/plugins.md)

## Skills

- OpenCode discovers `.opencode/skills/<skill-id>/SKILL.md`. Its `skills` setting can also name local directories or HTTP catalogs. [Source](https://opencode.ai/docs/skills.md)

## MCP

- OpenCode reads application MCP configuration from `mcp.servers`. [Source](https://opencode.ai/docs/mcp-servers.md)

## Hooks

- A server plugin can register hooks in executable code. [Source](https://opencode.ai/docs/build/plugins.md)

## Install and list

- Use `opencode plugin add @example/opencode-tui` to install a plugin into global configuration and `opencode plugin list` to list plugins. [Source](https://opencode.ai/docs/cli/commands.md)

## Configuration

- The documented global configuration path is `~/.config/opencode/opencode.jsonc`. [Source](https://opencode.ai/docs/plugins.md)

## Headless mode

- Use `opencode run --format json` to emit newline-delimited JSON for scripts. [Source](https://opencode.ai/docs/cli/commands.md)

## Naming

- Published plugins are npm packages such as `opencode-acme-plugin` or `@acme/opencode-plugin`, and a server plugin’s `id` comes from `Plugin.define`. [Source](https://opencode.ai/docs/build/plugins.md)

## Verified on binary

- The command `opencode plugin add <absolute-directory>` rejected the local path and required an npm or Git package specifier. [Source](https://opencode.ai/docs/build/plugins.md)
- With the local package explicitly listed under `plugins` in a fresh config, `opencode --standalone plugin list` reported no plugins for a package containing only package.json and skills. Installation and headless plugin loading are deferred. [Source](https://opencode.ai/docs/build/plugins.md)
