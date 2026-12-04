# Local CLI

Discover a tool by the task the user wants to complete. Limit the search to the named app when possible.

```sh
composio search "list unread email" --toolkits gmail
```

When you have a tool slug, run `composio execute <slug> --get-schema` to inspect its inputs. Use `composio execute <slug> -d @input.json` to run it with a local JSON file, or pass a JSON object directly. For a write, add `--dry-run` to validate the input before executing.

If CLI authentication is missing, ask the user to run `composio login`. For a missing app connection, use `composio link <toolkit>` and let the user authorize it. Resume the requested operation after the connection succeeds.

For workflows with loops or local files, inspect `composio run --help`. Return the data or link the user needs and keep account credentials private.
