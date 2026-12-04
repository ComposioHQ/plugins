# Pi

Version 1.8.0 · 2026-12-04

## Manifest

- A Pi package declares explicit resources under the `pi` key in its `package.json`. [Source](https://raw.githubusercontent.com/earendil-works/pi/v1.8.0/packages/coding-agent/docs/packages.md)

## Skills

- A skill is a directory containing `SKILL.md`, and Pi scans configured user and project skill locations recursively. [Source](https://raw.githubusercontent.com/earendil-works/pi/v1.8.0/packages/coding-agent/docs/skills.md)

## MCP

- Pi reads MCP servers from the user's or trusted project's `mcp.json`. Extensions can also register servers. [Source](https://raw.githubusercontent.com/earendil-works/pi/v1.8.0/packages/coding-agent/docs/mcp.md)

## Hooks

- Pi extensions can handle `tool_call` and `tool_result` events. [Source](https://raw.githubusercontent.com/earendil-works/pi/v1.8.0/packages/coding-agent/docs/mcp.md)

## Install and list

- Use `pi install <source>` to install a package and `pi list` to list configured packages. [Source](https://raw.githubusercontent.com/earendil-works/pi/v1.8.0/packages/coding-agent/docs/cli.md)

## Configuration

- Pi uses `~/.pi/agent` by default. Set `PI_CODING_AGENT_DIR` or pass the higher-priority `--agent-dir` flag. [Source](https://raw.githubusercontent.com/earendil-works/pi/v1.8.0/packages/coding-agent/docs/cli.md)

## Headless mode

- `pi --mode json "…"` writes JSONL events to stdout and exits, providing a noninteractive JSON mode. [Source](https://raw.githubusercontent.com/earendil-works/pi/v1.8.0/packages/coding-agent/docs/cli.md)

## Naming

- The package name identifies the npm artifact. Add the `pi-package` keyword for gallery discovery. [Source](https://raw.githubusercontent.com/earendil-works/pi/v1.8.0/packages/coding-agent/docs/packages.md)

## Verified on binary

- With a fresh HOME and PI_CODING_AGENT_DIR, `pi install <absolute-root>` followed by a `get_commands` request to `pi --mode rpc --no-session` returned `skill:composio` with package origin. [Source](https://raw.githubusercontent.com/earendil-works/pi/v1.8.0/packages/coding-agent/docs/packages.md)
