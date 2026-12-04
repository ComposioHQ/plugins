# Composio agent plugins

The Composio skill helps agents discover tools for connected apps and use them through the local Composio CLI or the hosted MCP server. Each supported harness loads the same Markdown skill. The release contains static skills, references, and host configuration. Install it once, then ask your agent to work with a connected app.

## Install

Clone the plugin-only release into a permanent location. Claude Code, Codex, and Pi can retain a reference to this directory.

```sh
git clone --branch release --single-branch https://github.com/ComposioHQ/plugins.git composio-plugin
plugin_dir="$(cd composio-plugin && pwd)"
```

Run the command for your harness from the same shell.

| Harness | Install |
| --- | --- |
| Claude Code | `claude plugin marketplace add "$plugin_dir" && claude plugin install composio@composio-plugins` |
| Codex | `codex plugin marketplace add "$plugin_dir" && codex plugin add composio@composio-plugins` |
| Pi | `pi install "$plugin_dir"` |
| Antigravity | `agy plugin install "$plugin_dir"` |
| Grok | `grok plugin install "$plugin_dir" --trust` |

OpenCode support is deferred. Pi supplies the routing skill for use with the CLI. The other four harnesses also declare the hosted Composio MCP server.

For authoring, evaluating, and releasing skills, see the [development guide](https://github.com/ComposioHQ/plugins/blob/main/docs/development.md).
