import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Clock, Config, Console, Effect } from "effect";
import { FetchHttpClient } from "effect/http";
import { checkListing } from "../src/delivery/listing-check";
import { listings } from "../src/delivery/listings";
import { probeMcp } from "../src/delivery/mcp-probe";
import { failed, renderReport, type Address } from "../src/delivery/report";
import { harnesses } from "../src/harness/registry";

const main = Effect.gen(function* () {
  const token = yield* Config.option(Config.Redacted("GITHUB_TOKEN"));
  const key = yield* Config.option(Config.Redacted("COMPOSIO_CONSUMER_API_KEY"));
  const listingReports = yield* Effect.forEach(listings, (listing) => checkListing(listing, token), {
    concurrency: 4,
  });
  const users = new Map<string, string[]>();

  const use = (url: string, user: string) => users.set(url, [...(users.get(url) ?? []), user]);

  for (const host of harnesses) {
    if (host.mcp) use(host.mcp.url, "ComposioHQ/plugins " + host.id);
  }

  for (const report of listingReports) {
    for (const url of report.urls) use(url, report.listing.marketplace);
  }

  const addresses: Address[] = [...users].map(([url, usedBy]) => ({ url, usedBy }));
  const probes = yield* Effect.forEach(addresses, (address) => probeMcp(address.url, key), { concurrency: 4 });
  const date = new Date(yield* Clock.currentTimeMillis).toISOString().slice(0, 10);

  yield* Console.log(renderReport(listingReports, probes, addresses, date));

  if (failed(listingReports, probes)) process.exitCode = 1;
});

if (import.meta.main) {
  BunRuntime.runMain(main.pipe(Effect.provide([BunServices.layer, FetchHttpClient.layer])));
}
