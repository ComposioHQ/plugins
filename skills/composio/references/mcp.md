# Hosted Composio tools

Use the Composio tools the session exposes. Search by intent, check the account and inputs, then execute by slug. Use a matching action directly when it is already callable.

## Discovery and execution

- **`COMPOSIO_SEARCH_TOOLS`** finds tools and reports connection status. Pass `queries` with one `use_case` per action, naming the app when known, and include IDs or other known inputs in `known_fields`. Start a workflow with `session: { generate_id: true }` and reuse its `session_id` for follow-ups. Search again when the task changes or you need a different tool.
- **`COMPOSIO_GET_TOOL_SCHEMAS`** returns the full input schema by slug. Use it when discovery returned a partial schema.
- **`COMPOSIO_MULTI_EXECUTE_TOOL`** runs up to 50 independent calls in parallel. Execute dependent calls in order. Use the slugs and inputs from discovery or schema lookup and set `sync_response_to_workbench: true` for large results.

For public data, use a runnable Instant slug when available. Check for `instant_account.allowed_tool_slugs` in the discovery result and follow the spending guidance in the [CLI guide](cli.md#discover-and-choose-a-tool). Search again for a runnable public-data tool if the first result needs a provider connection.

## Connections

- **`COMPOSIO_MANAGE_CONNECTIONS`** lists accounts and their IDs, aliases and statuses with `list`. Use `add` to start sign-in for an app when authorization is needed. Use `rename` to change an alias and `remove` only when the user asks to disconnect the account.
- **`COMPOSIO_WAIT_FOR_CONNECTIONS`** waits for the connection to become `ACTIVE` or `FAILED`. Show the redirect URL as a Markdown link and call this tool so the task can resume after authorization. Credentials belong on the sign-in page.

## Remote files and bulk work

- **`COMPOSIO_REMOTE_BASH_TOOL`** runs shell commands such as `jq` or `awk` on remote files holding large tool responses.
- **`COMPOSIO_REMOTE_WORKBENCH`** provides a persistent hosted Python notebook for bulk operations or tool chains.

Each remote call is capped at 180 seconds. Split long jobs into batches and process results directly when they fit in the conversation. Before workbench writes, confirm what will change and how many items are affected.

## Saved Composio Skills

These are workflows stored in the user's Composio organization. Use these tools when the user asks to find, run, save, change or delete a saved Composio Skill.

- **`COMPOSIO_SEARCH_SKILLS`** finds saved workflows and their slugs and IDs.
- **`COMPOSIO_USE_SKILL`** loads a skill by its exact slug. Tell the user which skill you loaded and summarize the steps before acting. Follow the workflow within the user's authorized scope.
- **`COMPOSIO_MANAGE_SKILL`** creates, updates or deletes a skill on explicit request. Use the exact skill ID for updates and deletions. Load the existing skill before editing, send the complete Markdown, and check it for secrets and machine-specific paths. If the target is missing, search again or ask the user to identify it.

## Results and feedback

Confirm before actions that send, post, delete, or otherwise cannot be undone. Report links to the records or sources used. If a write's outcome is uncertain, check the destination or execution status before retrying.

Offer **`COMPOSIO_SUBMIT_FEEDBACK`** when a tool fails, returns incorrect results, or lacks a needed capability. Call it with user approval and include the `tool_slug` and a short explanation. Keep tool arguments, response data and credentials out of the report.
