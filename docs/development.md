# Developing the Composio plugin

The following commands run from a source checkout on the default branch.

## Local checks

Bun runs the source-checkout development commands and CI tooling. Effect programs use platform services and the Bun entry points provide their implementations. Eval cases live in `evals/scenarios/` as data. Run `bun run typecheck`, `bun run lint`, `bun run format:check`, `bun run test:effect-rules`, and `bun test` after changing runner code.

Run `bun run lint --fix` to apply fixable lint rules, including blank lines between statement groups. Run `bun run format` to format the development TypeScript with Oxfmt.

Agent harnesses receive the static release tree. It contains Markdown skills and manifests that declare skill paths and hosted MCP URLs. The published Pi manifest declares only the skill directory.

Run `mise install` and `bun install --frozen-lockfile`. Use `bun run verify:install` to install the release tree in a fresh home for each harness and check that it lists the Composio skill. This check makes zero model calls. See [Authoring skills](https://github.com/ComposioHQ/plugins/blob/main/docs/authoring.md) to add or change a skill.


## Delivery check

Run `bun run check:delivery` to see what each marketplace installs today and whether its MCP address works. It makes zero model calls and prints a Markdown report. It exits 1 when a check fails.

- [listings.ts](../src/delivery/listings.ts) names each live listing, the repository it installs from, and how its plugin declares the MCP server. A listing follows the default branch unless its marketplace pins a commit. For Cursor, the check reads the pinned commit from the listing page.
- For each listing, the check reads the plugin manifest at that commit and resolves its MCP declaration. A path that leaves the plugin directory fails. An address that differs from the one this repository uses for the same marketplace is reported as a warning.
- Every MCP address, from the listings and from this repository's manifests, gets an unauthenticated `initialize` request. It must answer 401 with a `resource_metadata` challenge that describes the same address, and the authorization server must let a new client register. Any other status, including a server error, fails.
- With `COMPOSIO_CONSUMER_API_KEY` set, the check also opens an MCP session with the key and requires `tools/list` to return at least one tool. Without it, the report marks tools as not checked. An unauthenticated probe cannot tell a wrong path from a right one, because the server challenges every path under `/mcp`.

The [Check delivery](../.github/workflows/delivery.yml) workflow runs the check every day and on demand, and writes the report to the run summary. While the check fails, it keeps one open issue titled "Delivery check is failing" updated with the latest report, and closes it after the next passing run. Set the `COMPOSIO_CONSUMER_API_KEY` repository secret to include tool discovery. The Claude directory is not checked, because it serves a submitted copy of an internal repository.

## Harness integration

The [Harness contract](../src/harness/harness.ts) defines the operations every supported harness provides. Each directory owns its manifest rules, commands, credential names, inventory parser, and transcript evidence.

| Harness | Integration | Installed-skill inventory |
| --- | --- | --- |
| Claude Code | [claude](../src/harness/claude/) | `plugin details` |
| Codex | [codex](../src/harness/codex/) | App-server `skills/list` |
| Pi | [pi](../src/harness/pi/) | RPC `get_commands` |
| Antigravity | [antigravity](../src/harness/antigravity/) | `plugin list --json` |
| Grok | [grok](../src/harness/grok/) | `inspect --json` |

The [registry](../src/harness/registry.ts) controls which harnesses run and in what order. The [installer](../src/harness/install.ts) resolves the pinned executable, runs the install commands, and requires exactly one match from `isInstalledSkill`. The [grader](../evals/grade.ts) uses each harness's ordered transcript observations and its MCP declaration to decide whether a trigger eval passed.

To add a harness, implement `Harness` in a new directory, register it, and add its static manifest files. Update the install instructions and run the manifest, transcript, and clean-home install checks. OpenCode has a documentation entry and its installation is deferred.

## Evals

Run `bun run eval --id composio/triggers --ref HEAD --variant concise` to compare the committed skill, local edits and an alternative description. Live evals use provider credentials and incur model usage. The runner prints the path to its results.

Run `bun run eval --id composio/phase-3-smoke --harness claude --model haiku --env cli --ref main` for a 12-task smoke check. Use `composio/phase-3-benchmark` for the full set of 28 app tasks, 28 live web tasks and 42 negative tasks. Use `--env no-cli` to check routing without the CLI and `--variant prefer-composio` to include the experimental skill. The Phase 3 suites default to one repeat per task. The `--model` override requires a Claude or Codex harness selection.

`experiments/skills.json` defines the published skill variants, the stable variant, and the running experiment. An `overlay` variant copies its files on top of `skills/composio`, while a `skill` variant such as `legacy-cli` replaces it with a complete skill tree and is exempt from the 8,000-byte `SKILL.md` limit. See [Run a skill experiment](authoring.md#run-a-skill-experiment) to start, ramp, or end an experiment.

The local runner scores routing evidence from the CLI shim and harness events. It reports positive and negative results separately. The JSON report identifies blocked tasks, which do not contribute to the completed count.

Run `bun run eval --id composio/paid-web-search` with a signed-in Composio CLI to test catalog discovery. It issues one unfiltered Stripe news search and prints the tools and published rates it found. The regression tracks known web-search tools from Exa, Parallel, and Tavily. Any two providers pass if discovery surfaces their search tools and includes a USD rate per request or search in each tool’s Instant pricing. The command exits 1 for a discovery or pricing miss and 2 if the check could not run. It makes no model calls and executes no provider tools.

## Releases

The provisional npm package name is `@composio/agent-plugins` in `package.json`. Confirm that name, the repository, plugin and marketplace names before setting the GitHub Actions variable `PLUGIN_RELEASE_NAMES_CONFIRMED=true`. Configure npm trusted publishing or the workflow's `NPM_TOKEN` secret. The release workflow publishes version changes merged to the default branch.
