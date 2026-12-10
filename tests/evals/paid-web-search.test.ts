import { expect, test } from "bun:test";
import { Effect } from "effect";
import { gradePaidWebSearch } from "../../evals/grade-paid-web-search";

const grade = (response: unknown) => Effect.runSync(gradePaidWebSearch(JSON.stringify(response)));

const results = [
  {
    primary_tool_slugs: ["PARALLEL_SEARCH_WEB"],
    related_tool_slugs: ["PARALLEL_SEARCH", "EXA_GET_CONTENTS_ACTION", "TAVILY_SEARCH"],
  },
];
const toolkit_connection_statuses = [
  {
    toolkit: "parallel",
    instant_account: {
      prices: {
        PARALLEL_SEARCH_WEB: { description: "$0.001–$0.005 per request" },
        PARALLEL_SEARCH: { description: "$1 per 1,000 searches" },
      },
    },
  },
  { toolkit: "exa", instant_account: { prices: { EXA_SEARCH: { description: "$1/call" } } } },
];

test("two priced tools from one provider count once and an unsurfaced search cannot count", () => {
  expect(grade({ results, toolkit_connection_statuses })).toMatchObject({
    status: "failed",
    surfacedProviders: 2,
    pricedProviders: 1,
  });
});

test("two distinct surfaced providers with comparable paid rates pass", () => {
  const withExa = [{ ...results[0], related_tool_slugs: ["EXA_SEARCH"] }];

  expect(grade({ results: withExa, toolkit_connection_statuses })).toMatchObject({
    status: "passed",
    surfacedProviders: 2,
    pricedProviders: 2,
  });
});

test("an unspecified price, a pricing link, and a free rate cannot count as a paid quote", () => {
  for (const description of ["$5", "https://example.com/pricing", "$0/call"]) {
    const statuses = [
      ...toolkit_connection_statuses,
      {
        toolkit: "tavily",
        instant_account: {
          prices: { TAVILY_SEARCH: { description } },
        },
      },
    ];

    expect(grade({ results, toolkit_connection_statuses: statuses }).pricedProviders).toBe(1);
  }
});

test("malformed search data fails with a transcript error", () => {
  const error = Effect.runSync(Effect.flip(gradePaidWebSearch('{"results":[{"primary_tool_slugs":null}]}')));

  expect(error._tag).toBe("TranscriptMalformed");
});
