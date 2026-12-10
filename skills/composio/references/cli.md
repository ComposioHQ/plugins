# Local CLI

Check the signed-in account with `composio whoami`. If authentication is missing, ask the user to run `composio login`.

## Discover and choose a tool

Describe the task in plain English and name the app when the user does. Batch related queries as separate quoted arguments. Skip discovery when the exact slug is known, and check inputs and any cost before execution.

```sh
composio search "list unread email" --toolkits gmail
composio search "news search with serper"
```

Match the selected tool's toolkit to its entry in `toolkit_connection_statuses`.

- `has_active_connection: true` with no `instant_account` means the user's connected account can run the tool.
- When using an `instant_account`, check that the slug is in `instant_account.allowed_tool_slugs`. Execute it with `--account instant_account` to use Composio-managed access and bill the Composio wallet.
- A missing personal account connection requires authorization. Run `composio link <toolkit> --no-browser --no-wait`, show the returned `redirect_url`, and resume after the user approves.

For public data such as news or a public page, skip `composio link`. If the first result requires a provider connection, pick another runnable result or search again for an Instant tool, for example `composio search "scrape a page with firecrawl"`. Use the user's existing provider account when requested.

A request to use Composio authorizes discovery. When spending needs approval, share the rate when available and wait before execution. If the user already approved the paid lookup and its cost fits their budget, proceed. For bulk calls, agree on the batch and spending limit before executing. After a paid call, disclose the cost returned by the tool. Say when the result omits the amount.

## Check inputs and execute

Use `composio execute <slug> --get-schema` when the required inputs are unclear. Run with `-d '<json>'` or `-d @input.json`. For uncertain write inputs, preview with `--dry-run`. Use `composio execute --parallel` with repeated slug and argument groups for independent calls. Include `--account instant_account` in each Instant call's group. For loops or workflows with local files, inspect `composio run --help`.

Exit code 75 indicates a temporary failure. If the result says `"retry": "check-first"` or a write's outcome is uncertain, verify that outcome before any retry. Return links to the records or sources used and report partial results or failures. Keep account credentials private.

Saved Composio Skills and the hosted workbench use the [MCP route](mcp.md).
