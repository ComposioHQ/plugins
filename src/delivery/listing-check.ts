import { Effect, Option, Path, Predicate, Result, Schema } from "effect";
import type { Redacted } from "effect";
import { HttpClientRequest } from "effect/http";
import { DeliveryError, fail, getJson, github, send, warn, type Finding } from "./http";
import type { Listing } from "./listings";

const Commit = Schema.Struct({
  sha: Schema.String,
  commit: Schema.Struct({ committer: Schema.Struct({ date: Schema.String }) }),
});
const Comparison = Schema.Struct({ ahead_by: Schema.Int });
const Manifest = Schema.Record(Schema.String, Schema.Unknown);
const Servers = Schema.Record(Schema.String, Schema.Struct({ url: Schema.String }));
const ServersFile = Schema.Struct({ mcpServers: Servers });
const decodeField = Schema.decodeUnknownEffect(Schema.Union([Schema.String, Servers]));

export interface Installed {
  readonly sha: string;
  readonly date: string;
  /** Commits on the default branch after the pinned commit. Null when the marketplace follows the branch. */
  readonly behind: number | null;
}

export interface ListingReport {
  readonly listing: Listing;
  readonly installed: Installed | null;
  readonly urls: readonly string[];
  readonly findings: readonly Finding[];
}

/** Reads the commit a Cursor listing page serves from the page's embedded plugin record. */
export const pinnedCommit = (page: string, repo: string) => {
  const escaped = "https://github.com/" + repo;
  const pattern = /\\?"gitUrl\\?":\\?"([^"\\]+)\\?",\\?"gitRef\\?":\\?"([0-9a-f]{40})\\?"/g;

  for (const [, url, sha] of page.matchAll(pattern)) {
    if (url.replace(/\.git$/, "") === escaped) return Option.some(sha);
  }

  return Option.none<string>();
};

const resolveRef = (listing: Listing) =>
  Effect.gen(function* () {
    if (listing.source.kind === "default-branch") return "HEAD";

    const { url } = listing.source;
    const page = yield* send(HttpClientRequest.get(url));

    if (page.status !== 200) return yield* new DeliveryError({ message: url + " returned " + page.status });

    const sha = pinnedCommit(page.body, listing.repo);

    if (Option.isNone(sha)) {
      return yield* new DeliveryError({ message: url + " no longer names a commit of " + listing.repo });
    }

    return sha.value;
  });

/** Resolves a path from the plugin directory, refusing one that leaves it. */
const pluginPath = (listing: Listing, file: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const root = listing.root || ".";
    const resolved = path.normalize(path.join(root, file));
    const relative = path.relative(root, resolved);

    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      return yield* new DeliveryError({
        message: `${listing.manifest} declares MCP servers at "${file}", which points outside the plugin directory`,
      });
    }

    return resolved;
  });

const raw = (listing: Listing, sha: string, file: string) =>
  HttpClientRequest.get(`https://raw.githubusercontent.com/${listing.repo}/${sha}/${file}`);

const declaredUrls = (listing: Listing, sha: string, manifest: Record<string, unknown>) =>
  Effect.gen(function* () {
    if (!listing.mcpServers) return [];

    if (!Object.hasOwn(manifest, "mcpServers")) {
      return yield* new DeliveryError({ message: listing.manifest + " declares no MCP server" });
    }

    const field = yield* decodeField(manifest.mcpServers).pipe(
      Effect.mapError(
        (cause) =>
          new DeliveryError({
            message: listing.manifest + " has an invalid mcpServers field: " + cause.message,
            cause,
          }),
      ),
    );

    if (!Predicate.isString(field)) return Object.values(field).map((server) => server.url);

    const location = yield* pluginPath(listing, field);
    const servers = yield* getJson(raw(listing, sha, location), ServersFile);

    return Object.values(servers.mcpServers).map((server) => server.url);
  });

export const checkListing = (listing: Listing, token: Option.Option<Redacted.Redacted>) =>
  Effect.gen(function* () {
    const api = "https://api.github.com/repos/" + listing.repo;
    const ref = yield* resolveRef(listing);
    const commit = yield* getJson(github(api + "/commits/" + ref, token), Commit);

    let behind: number | null = null;

    if (listing.source.kind !== "default-branch") {
      behind = (yield* getJson(github(`${api}/compare/${commit.sha}...HEAD`, token), Comparison)).ahead_by;
    }

    const installed = { sha: commit.sha, date: commit.commit.committer.date, behind };
    const path = yield* Path.Path;
    const manifestPath = path.join(listing.root || ".", listing.manifest);
    const manifest = yield* getJson(raw(listing, commit.sha, manifestPath), Manifest);
    const declared = yield* Effect.result(declaredUrls(listing, commit.sha, manifest));

    if (Result.isFailure(declared)) {
      return { listing, installed, urls: [], findings: [fail(declared.failure.message)] } satisfies ListingReport;
    }

    const urls = declared.success;
    const findings: Finding[] = [];

    if (listing.expectedUrl !== null && !urls.includes(listing.expectedUrl)) {
      findings.push(
        warn(`declares ${urls.join(", ") || "no MCP address"}, while this repository uses ${listing.expectedUrl}`),
      );
    }

    return { listing, installed, urls, findings } satisfies ListingReport;
  }).pipe(
    Effect.catchTag("DeliveryError", (error) =>
      Effect.succeed({ listing, installed: null, urls: [], findings: [fail(error.message)] } satisfies ListingReport),
    ),
  );
