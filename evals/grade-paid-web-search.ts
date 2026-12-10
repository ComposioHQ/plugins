import { Effect, Schema } from "effect";
import { TranscriptMalformed } from "./errors";
import { object } from "../src/harness/transcript";
import paidWebSearch from "./scenarios/paid-web-search.json";

const SearchResult = Schema.Struct({
  primary_tool_slugs: Schema.Array(Schema.String),
  related_tool_slugs: Schema.Array(Schema.String),
});

const decodeResponse = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      results: Schema.Array(SearchResult).check(Schema.isMaxLength(1)),
      toolkit_connection_statuses: Schema.optional(Schema.Unknown),
    }),
  ),
);

function isPaidRate(value: unknown): value is string {
  if (typeof value !== "string") return false;

  const rate =
    /(?:\$|\bUSD\s*)\s*(\d+(?:\.\d+)?)(?:\s*[-–]\s*\$?(\d+(?:\.\d+)?))?\s*(?:\/|\bper\b)\s*(?:[1-9][\d,]*k?\s*)?(?:requests?|search(?:es)?|calls?|quer(?:y|ies))\b/i.exec(
      value,
    );

  return rate !== null && Number(rate[2] ?? rate[1]) > 0;
}

export const gradePaidWebSearch = (transcript: string) =>
  Effect.gen(function* () {
    const { results, toolkit_connection_statuses: statuses } = yield* decodeResponse(transcript).pipe(
      Effect.mapError((cause) => new TranscriptMalformed({ message: "Unexpected composio search result", cause })),
    );
    const result = results[0];
    const slugs = result ? [...result.primary_tool_slugs, ...result.related_tool_slugs] : [];
    const providers = Object.entries(paidWebSearch.searchTools).map(([provider, tools]) => {
      const surfaced = tools.filter((slug) => slugs.includes(slug));
      const status = Array.isArray(statuses) ? statuses.find((item) => object(item).toolkit === provider) : undefined;
      const prices = object(object(object(status).instant_account).prices);
      const quotes = surfaced.flatMap((slug) => {
        const rate = object(prices[slug]).description;

        return isPaidRate(rate) ? [{ slug, rate }] : [];
      });

      return { provider, surfaced, quotes };
    });
    const pricedProviders = providers.filter((p) => p.quotes.length > 0).length;

    return {
      status: pricedProviders >= 2 ? ("passed" as const) : ("failed" as const),
      surfacedProviders: providers.filter((p) => p.surfaced.length).length,
      pricedProviders,
      providers,
    };
  });
