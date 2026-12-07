import { spawnSync } from "node:child_process";

export const paidWebSearch = {
  id: "composio/paid-web-search",
  query: "recent web news articles search Stripe headline date original URL",
};

// Reference tools for this regression. Extractors and monitors cannot find an article.
const searchTools = {
  exa: ["EXA_SEARCH"],
  parallel: ["PARALLEL_SEARCH_WEB", "PARALLEL_SEARCH"],
  tavily: ["TAVILY_SEARCH"],
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function strings(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every(item => typeof item === "string"))
    throw Error("Unexpected composio search result: expected a list of strings");
  return value;
}

// Accept a USD quote with an explicit billing unit, including rates per 1K searches.
function isPaidRate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const rate = /(?:\$|\bUSD\s*)\s*(\d+(?:\.\d+)?)(?:\s*[-–]\s*\$?(\d+(?:\.\d+)?))?\s*(?:\/|\bper\b)\s*(?:[1-9][\d,]*k?\s*)?(?:requests?|search(?:es)?|calls?|quer(?:y|ies))\b/i.exec(value);
  return rate !== null && Number(rate[2] ?? rate[1]) > 0;
}

export function gradePaidWebSearch(response: unknown) {
  const { results, toolkit_connection_statuses: statuses } = record(response);
  if (!Array.isArray(results) || results.length > 1)
    throw Error("Expected results for one composio search query");
  const result = record(results[0]);
  const slugs = results.length ? [
    ...strings(result.primary_tool_slugs), ...strings(result.related_tool_slugs),
  ] : [];
  const providers = Object.entries(searchTools).map(([provider, tools]) => {
    const surfaced = tools.filter(slug => slugs.includes(slug));
    const status = Array.isArray(statuses)
      ? statuses.find(item => record(item).toolkit === provider)
      : undefined;
    const prices = record(record(record(status).instant_account).prices);
    const quotes = surfaced.flatMap(slug => {
      const rate = record(prices[slug]).description;
      return isPaidRate(rate) ? [{ slug, rate }] : [];
    });
    return { provider, surfaced, quotes };
  });
  const pricedProviders = providers.filter(p => p.quotes.length > 0).length;
  return {
    status: pricedProviders >= 2 ? "passed" : "failed",
    surfacedProviders: providers.filter(p => p.surfaced.length).length,
    pricedProviders,
    providers,
  };
}

export function runPaidWebSearch(): number {
  const run = spawnSync("composio", ["search", paidWebSearch.query, "--json"], {
    encoding: "utf8", timeout: 60_000,
  });
  if (run.error) throw run.error;
  if (run.status !== 0) throw Error(run.stderr.trim() || "composio search failed");
  const report = gradePaidWebSearch(JSON.parse(run.stdout));
  console.log(JSON.stringify({ ...paidWebSearch, ...report }, null, 2));
  return report.status === "passed" ? 0 : 1;
}
