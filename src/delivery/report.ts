import type { Finding } from "./http";
import type { ListingReport } from "./listing-check";
import type { ProbeReport } from "./mcp-probe";

export interface Address {
  readonly url: string;
  readonly usedBy: readonly string[];
}

const cell = (text: string) => text.replaceAll("|", "\\|").replaceAll("\n", " ");

const result = (findings: readonly Finding[]) => {
  if (findings.length === 0) return "✅ ok";

  return findings.map((finding) => (finding.level === "fail" ? "❌ " : "⚠️ ") + finding.message).join("<br>");
};

const installed = (report: ListingReport) => {
  if (report.installed === null) return "unknown";

  const { sha, date, behind } = report.installed;
  const commit = `[${sha.slice(0, 7)}](https://github.com/${report.listing.repo}/commit/${sha})`;
  const age = date.slice(0, 10);

  if (behind === null) return `default branch, ${commit} (${age})`;

  if (behind === 0) return `pinned ${commit} (${age}), the default branch's latest commit`;

  return `pinned ${commit} (${age}), ${behind} commits behind the default branch`;
};

const tools = (probe: ProbeReport) => {
  if (probe.tools !== null) return String(probe.tools);

  return probe.signIn ? "not checked" : "–";
};

export const failed = (listings: readonly ListingReport[], probes: readonly ProbeReport[]) =>
  [...listings, ...probes].some((report) => report.findings.some((finding) => finding.level === "fail"));

export const renderReport = (
  listings: readonly ListingReport[],
  probes: readonly ProbeReport[],
  addresses: readonly Address[],
  date: string,
) => {
  const usedBy = new Map(addresses.map((address) => [address.url, address.usedBy.join(", ")]));
  const lines = [
    `# Delivery check · ${date}`,
    "",
    failed(listings, probes) ? "❌ At least one check failed." : "✅ Every check passed.",
    "",
    "## What each marketplace installs",
    "",
    "| Marketplace | Repository | Installs | MCP address | Result |",
    "| --- | --- | --- | --- | --- |",
    ...listings.map((report) =>
      [
        "",
        report.listing.marketplace,
        `[${report.listing.repo}](https://github.com/${report.listing.repo})`,
        installed(report),
        report.urls.join("<br>") || "none",
        result(report.findings),
        "",
      ]
        .map(cell)
        .join(" | ")
        .trim(),
    ),
    "",
    "## MCP addresses",
    "",
    "| Address | Used by | Sign-in | Tools | Result |",
    "| --- | --- | --- | --- | --- |",
    ...probes.map((probe) =>
      [
        "",
        probe.url,
        usedBy.get(probe.url) ?? "",
        probe.signIn ? "ok" : "failed",
        tools(probe),
        result(probe.findings),
        "",
      ]
        .map(cell)
        .join(" | ")
        .trim(),
    ),
    "",
  ];

  return lines.join("\n");
};
