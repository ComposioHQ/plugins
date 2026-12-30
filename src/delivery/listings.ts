import { mcpUrls } from "../harness/plugin";

/** Where a marketplace takes the plugin from: the repository's default branch, or a commit pinned on its listing page. */
export type ListingSource =
  | { readonly kind: "default-branch" }
  | { readonly kind: "cursor-page"; readonly url: string };

export interface Listing {
  readonly marketplace: string;
  readonly repo: string;
  readonly source: ListingSource;
  /** Plugin directory inside the repository. Manifest and MCP paths resolve from here. */
  readonly root: string;
  readonly manifest: string;
  /** Whether the plugin declares an MCP server in the manifest's `mcpServers` field, as a path or inline. */
  readonly mcpServers: boolean;
  /** The address the release tree in this repository uses for the same marketplace. */
  readonly expectedUrl: string | null;
}

// Plugins that people install today. Each entry names the repository and commit that the marketplace serves.
// The Claude directory is missing: it serves a submitted copy of an internal repository that this check cannot read.
export const listings: readonly Listing[] = [
  {
    marketplace: "Claude Code",
    repo: "ComposioHQ/composio-plugin-cc",
    source: { kind: "default-branch" },
    root: "plugins/composio",
    manifest: ".claude-plugin/plugin.json",
    mcpServers: false,
    expectedUrl: null,
  },
  {
    marketplace: "Codex",
    repo: "ComposioHQ/composio-plugin-openai",
    source: { kind: "default-branch" },
    root: "plugins/composio",
    manifest: ".codex-plugin/plugin.json",
    mcpServers: false,
    expectedUrl: null,
  },
  {
    marketplace: "Cursor and Grok Build",
    repo: "ComposioHQ/composio-mcp-plugin",
    source: { kind: "cursor-page", url: "https://cursor.com/marketplace/composio" },
    root: "",
    manifest: ".cursor-plugin/plugin.json",
    mcpServers: true,
    expectedUrl: mcpUrls.default,
  },
];
