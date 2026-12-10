# Developing the Composio plugin

The following commands run from a source checkout on the default branch.

## Local checks

The plugin and skill definitions are static. Development runners use Effect v4, and eval cases live in `evals/scenarios/` as data. Run `bun run typecheck`, `bun run lint:effect-rules`, `bun run test:effect-rules`, and `bun test` after changing runner code.

Run `mise install` and `bun install --frozen-lockfile`. Use `bun run verify:install` to install the release tree in a fresh home for each harness and check that it lists the Composio skill. This check makes zero model calls. See [Authoring skills](https://github.com/ComposioHQ/plugins/blob/main/docs/authoring.md) to add or change a skill.

Run `bun run eval --id composio/triggers --ref HEAD --variant concise` to compare the committed skill, local edits and an alternative description. Live evals use provider credentials and incur model usage. The runner prints the path to its results.

Run `bun run eval --id composio/paid-web-search` with a signed-in Composio CLI to test catalog discovery. It issues one unfiltered Stripe news search and prints the tools and published rates it found. The regression tracks known web-search tools from Exa, Parallel, and Tavily. Any two providers pass if discovery surfaces their search tools and includes a USD rate per request or search in each tool’s Instant pricing. The command exits 1 for a discovery or pricing miss and 2 if the check could not run. It makes no model calls and executes no provider tools.

## Releases

The provisional npm package name is `@composio/agent-plugins` in `package.json`. Confirm that name, the repository, plugin and marketplace names before setting the GitHub Actions variable `PLUGIN_RELEASE_NAMES_CONFIRMED=true`. Configure npm trusted publishing or the workflow's `NPM_TOKEN` secret. The release workflow publishes version changes merged to the default branch.
