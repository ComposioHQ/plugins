# Composio agent plugins

The Composio skill helps agents discover tools for connected apps and use them through the local Composio CLI or the hosted MCP server. Each supported harness loads the same Markdown skill. The release contains static skills, references, and host configuration. Install it once, then ask your agent to work with a connected app.

## Install

Each command installs the plugin-only `release` branch from GitHub.

| Harness | Install |
| --- | --- |
| Claude Code | `claude plugin marketplace add https://github.com/ComposioHQ/plugins.git#release && claude plugin install composio@composio-plugins` |
| Codex | `codex plugin marketplace add ComposioHQ/plugins --ref release && codex plugin add composio@composio-plugins` |
| Pi | `pi install git:github.com/ComposioHQ/plugins@release` |
| Antigravity | `agy plugin install https://github.com/ComposioHQ/plugins/tree/release` |
| Grok | `grok plugin install ComposioHQ/plugins@release --trust` |

Pi runs `npm install` in the cloned package, so it needs `npm` on your `PATH`.

OpenCode support is deferred. Pi supplies the routing skill for use with the CLI. The other four harnesses also declare the hosted Composio MCP server.

## Update

| Harness | Update |
| --- | --- |
| Claude Code | `claude plugin marketplace update composio-plugins && claude plugin update composio@composio-plugins`, then restart Claude Code |
| Codex | `codex plugin marketplace upgrade composio-plugins` |
| Pi | `pi update git:github.com/ComposioHQ/plugins@release` |
| Antigravity | Run the install command again. It replaces the installed copy. |
| Grok | `grok plugin update composio` |

For authoring, evaluating, and releasing skills, see the [development guide](https://github.com/ComposioHQ/plugins/blob/main/docs/development.md).
