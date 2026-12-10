# Upgrading Effect v4

1. Check the pinned versions of `effect` and `@effect/platform-bun` in `package.json`. Match the Composio TypeScript repository when moving both packages.
2. Install the two versions together with Bun and update `bun.lock`. Inspect the installed package exports and type declarations for moved or renamed APIs.
3. Run typecheck, Effect lint, the lint rule fixtures, and the Bun test suite.
4. Exercise the affected entry points. For release changes, build the release tree and verify its manifests. For installation changes, run the native install probes.
