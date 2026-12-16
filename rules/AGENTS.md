# Composio in Antigravity

Antigravity's terminal sandbox hides folders outside the workspace and blocks network access. A `composio` command that fails inside the sandbox with `operation not permitted`, `command not found`, or exit code 75 ("Could not read your account from Composio") was blocked by the sandbox. It does not mean the CLI is missing, broken, or signed out.

Run the same command again outside the sandbox, which asks the user to approve it. Do not change the user's permission settings yourself.
