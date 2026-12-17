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

## Use the hosted MCP server without the plugin

MCP clients can connect to Composio's hosted server directly. Each client asks you to sign in to Composio with OAuth before the tools load.

| Client | Setup | Sign in |
| --- | --- | --- |
| Claude Code | `claude mcp add --transport http --scope user composio https://connect.composio.dev/mcp/claude` | `/mcp` in a session |
| Codex | `codex mcp add composio --url https://connect.composio.dev/mcp/openai` | Starts right after `add`, or `codex mcp login composio` |

To add the Codex server without signing in yet, put this in `~/.codex/config.toml`:

```toml
[mcp_servers.composio]
url = "https://connect.composio.dev/mcp/openai"
```

Other clients that read an `mcpServers` JSON file can use:

```json
{
  "mcpServers": {
    "composio": {
      "type": "http",
      "url": "https://connect.composio.dev/mcp"
    }
  }
}
```

The server exposes these tools. Effects follow [the skill's MCP guide](skills/composio/references/mcp.md).

| Tool | Effect |
| --- | --- |
| `COMPOSIO_SEARCH_TOOLS` | Read-only |
| `COMPOSIO_GET_TOOL_SCHEMAS` | Read-only |
| `COMPOSIO_MULTI_EXECUTE_TOOL` | Writes or deletes, depending on the app tools it runs |
| `COMPOSIO_MANAGE_CONNECTIONS` | Deletes. `list` reads, `add` and `rename` write, `remove` disconnects an account |
| `COMPOSIO_WAIT_FOR_CONNECTIONS` | Read-only |
| `COMPOSIO_REMOTE_BASH_TOOL` | Unclear. Runs shell commands on remote files |
| `COMPOSIO_REMOTE_WORKBENCH` | Writes |
| `COMPOSIO_SEARCH_SKILLS` | Read-only |
| `COMPOSIO_USE_SKILL` | Read-only. Loads a saved skill |
| `COMPOSIO_MANAGE_SKILL` | Deletes. Creates, updates or deletes saved skills |
| `COMPOSIO_SUBMIT_FEEDBACK` | Writes. Sends a feedback report |

For authoring, evaluating, and releasing skills, see the [development guide](https://github.com/ComposioHQ/plugins/blob/main/docs/development.md).
