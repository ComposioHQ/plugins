# Grok

Version 1.0.100 · 2026-12-04

## Manifest

- An optional `plugin.json` manifest sits in the plugin directory and can add metadata or override component paths. [Source](https://raw.githubusercontent.com/xai-org/grok-build/main/crates/codegen/xai-grok-pager/docs/user-guide/09-plugins.md)

## Skills

- Plugin skills are `SKILL.md` files under the plugin's `skills/` directory. [Source](https://raw.githubusercontent.com/xai-org/grok-build/main/crates/codegen/xai-grok-pager/docs/user-guide/09-plugins.md)

## MCP

- A plugin declares its MCP servers in its `.mcp.json` file, and trusted plugin servers attach to the session. [Source](https://raw.githubusercontent.com/xai-org/grok-build/main/crates/codegen/xai-grok-pager/docs/user-guide/09-plugins.md)

## Hooks

- Plugin hooks are declared in `hooks/hooks.json`. [Source](https://raw.githubusercontent.com/xai-org/grok-build/main/crates/codegen/xai-grok-pager/docs/user-guide/09-plugins.md)

## Install and list

- Noninteractive install and listing use `grok plugin install <source> --trust` and `grok plugin list [--json] [--available]`. [Source](https://raw.githubusercontent.com/xai-org/grok-build/main/crates/codegen/xai-grok-pager/docs/user-guide/09-plugins.md)

## Configuration

- `GROK_HOME` overrides the configuration directory, which defaults to `~/.grok`. [Source](https://raw.githubusercontent.com/xai-org/grok-build/main/crates/codegen/xai-grok-pager/docs/user-guide/14-headless-mode.md)

## Headless mode

- Running `grok -p <prompt> --output-format json` produces a single JSON object in headless mode. [Source](https://raw.githubusercontent.com/xai-org/grok-build/main/crates/codegen/xai-grok-pager/docs/user-guide/14-headless-mode.md)

## Naming

- Marketplace plugin IDs use required kebab-case `name` values. [Source](https://raw.githubusercontent.com/xai-org/plugin-marketplace/main/README.md)

## Verified on binary

- In a fresh HOME with GROK_HOME, `grok plugin install <dir> --trust` accepted `.grok-plugin/plugin.json`. The output of `grok inspect --json` included the package skill, its plugin origin, zero hooks and the hosted HTTP server. [Source](https://raw.githubusercontent.com/xai-org/plugin-marketplace/main/README.md)
- A clean-home `grok -p /composio:digest-probe --output-format stream-json` stopped before a model turn and requested XAI_API_KEY or a login. Headless skill loading remains unverified. [Source](https://raw.githubusercontent.com/xai-org/plugin-marketplace/main/README.md)
