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

## Development

Run `mise install` and `bun install --frozen-lockfile`. Use `bun run verify:install` to install the release tree in a fresh home for each harness and check that it lists the Composio skill. This check makes zero model calls. See [Authoring skills](https://github.com/ComposioHQ/plugins/blob/main/docs/authoring.md) to add or change a skill.

Run `bun run eval --id composio/triggers --ref HEAD --variant concise` to compare the committed skill, local edits and an alternative description. Live evals use provider credentials and incur model usage. The runner prints the path to its results.

## Releases

The provisional npm package name is `@composio/agent-plugins` in `package.json`. Confirm that name, the repository, plugin and marketplace names before setting the GitHub Actions variable `PLUGIN_RELEASE_NAMES_CONFIRMED=true`. Configure npm trusted publishing or the workflow's `NPM_TOKEN` secret. The release workflow publishes version changes merged to the default branch.
