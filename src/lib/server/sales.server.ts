// Sales by channel (9 December 2026): where leads and revenue come from, from
// the site's Google Analytics report; what its search clicks would cost as
// Google Ads clicks; and branded searches by month, the clearest sign of
// people who heard of the business elsewhere (an AI answer, say) and searched
// its name. Server only.
import { exec, first, rows } from "./db.server";
import { activeSiteId } from "./sites.server";
import { money, type ChannelReport, type Money } from "../channels";
import { brandFromUrl, isBranded, parseBrandTerms } from "../visibility-gap";
import { planFor, type PlanId } from "../plans";

export class SalesError extends Error {}

type User = { id: number; plan: PlanId };

export type SalesState = {
  available: boolean;
  siteUrl: string | null;
  analytics: "none" | "no_channels" | "ready";
  channels: ChannelReport | null;
  money: Money | null;
  values: { seoSpend: number | null; leadValue: number | null };
  /** Search clicks a month and how many of them carry a real Google Ads price. */
  adBasis: { clicks: number; priced: number; estimatedCpc: number | null } | null;
  brand: { months: string[]; clicks: number[] } | null;
  /** Whether Analytics records leads and sales at all, from the latest report. */
  tracking: import("../lead-worth").Tracking | null;
};

const iso = (v: Date | string) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);

/** Non branded searches with the most clicks over the last four weeks. */
export async function clickedQueries(
  siteId: number,
  limit = 100,
): Promise<Array<{ query: string; clicks: number }>> {
  const site = await first<{ url: string; brand_terms: string | null }>(
    "SELECT url, brand_terms FROM sites WHERE id = ?",
    [siteId],
  );
  if (!site) return [];
  const terms = parseBrandTerms(site.brand_terms || brandFromUrl(site.url));
  const weeks = (
    await rows<{ week: Date | string }>(
      "SELECT DISTINCT week FROM gsc_weekly_rows WHERE site_id = ? AND dim = 'query' ORDER BY week DESC LIMIT 4",
      [siteId],
    )
  ).map((w) => iso(w.week));
  if (!weeks.length) return [];
  const list = await rows<{ item: string; clicks: number }>(
    `SELECT item, SUM(clicks) AS clicks FROM gsc_weekly_rows
      WHERE site_id = ? AND dim = 'query' AND item <> '' AND week IN (${weeks.map(() => "?").join(",")})
      GROUP BY item_hash, item HAVING clicks > 0 ORDER BY clicks DESC LIMIT ?`,
    [siteId, ...weeks, limit * 2],
  );
  return list
    .filter((r) => !isBranded(r.item, terms))
    .slice(0, limit)
    .map((r) => ({ query: r.item.trim().toLowerCase().slice(0, 120), clicks: Number(r.clicks) }));
}

/** What the site's non branded search clicks would cost a month as Google Ads clicks. */
async function adEquivalent(
  siteId: number,
): Promise<SalesState["adBasis"] & { value: number | null }> {
  const { cpcLocation, cpcEstimate } = await import("./gap-cpc.server");
  const location = await cpcLocation(siteId);
  const queries = await clickedQueries(siteId, 100);
  const clicks = queries.reduce((n, q) => n + q.clicks, 0);
  if (location === null || !queries.length)
    return { clicks, priced: 0, estimatedCpc: null, value: null };
  const prices = new Map(
    (
      await rows<{ keyword: string; cpc: number }>(
        `SELECT keyword, cpc FROM dfs_volume WHERE location = ? AND cpc IS NOT NULL
          AND keyword IN (${queries.map(() => "?").join(",")})`,
        [location, ...queries.map((q) => q.query)],
      )
    ).map((r) => [r.keyword.toLowerCase(), Number(r.cpc)]),
  );
  const estimate = (await cpcEstimate(siteId, location).catch(() => null))?.cpc ?? null;
  let value = 0;
  let priced = 0;
  for (const q of queries) {
    const cpc = prices.get(q.query);
    if (cpc !== undefined) {
      value += q.clicks * cpc;
      priced += q.clicks;
    } else if (estimate) value += q.clicks * estimate;
  }
  // Four weeks of clicks, as a month.
  const monthly = Math.round((value * 30) / 28);
  return {
    clicks: Math.round((clicks * 30) / 28),
    priced: Math.round((priced * 30) / 28),
    estimatedCpc: estimate,
    value: priced || estimate ? monthly : null,
  };
}

/** Branded search clicks by month over the last 12 months. */
async function brandTrend(siteId: number, months: string[]): Promise<SalesState["brand"]> {
  const site = await first<{ url: string; brand_terms: string | null }>(
    "SELECT url, brand_terms FROM sites WHERE id = ?",
    [siteId],
  );
  if (!site) return null;
  const terms = parseBrandTerms(site.brand_terms || brandFromUrl(site.url));
  if (!terms.length) return null;
  const list = await rows<{ item: string; m: string; clicks: number }>(
    `SELECT item, DATE_FORMAT(week, '%Y-%m') AS m, SUM(clicks) AS clicks FROM gsc_weekly_rows
      WHERE site_id = ? AND dim = 'query' AND item <> '' AND week >= ?
      GROUP BY item_hash, item, m`,
    [siteId, `${months[0]}-01`],
  );
  const index = new Map(months.map((m, i) => [m, i]));
  const clicks = months.map(() => 0);
  for (const r of list) {
    const i = index.get(r.m);
    if (i !== undefined && isBranded(r.item, terms)) clicks[i]! += Number(r.clicks);
  }
  return clicks.some((c) => c > 0) ? { months, clicks } : null;
}

export async function salesState(user: User): Promise<SalesState | null> {
  const siteId = await activeSiteId(user.id);
  if (!siteId) return null;
  const site = await first<{
    url: string;
    ga4_property: string | null;
    seo_spend_usd: number | null;
    lead_value_usd: number | null;
  }>("SELECT url, ga4_property, seo_spend_usd, lead_value_usd FROM sites WHERE id = ?", [siteId]);
  if (!site) return null;
  const values = {
    seoSpend: site.seo_spend_usd === null ? null : Number(site.seo_spend_usd),
    leadValue: site.lead_value_usd === null ? null : Number(site.lead_value_usd),
  };
  const base: SalesState = {
    available: planFor(user.plan).limits.salesByChannel,
    siteUrl: site.url,
    analytics: site.ga4_property ? "no_channels" : "none",
    channels: null,
    money: null,
    values,
    adBasis: null,
    brand: null,
    tracking: null,
  };
  if (!base.available || !site.ga4_property) return base;
  const { latestReportFor } = await import("./analytics.server");
  const report = await latestReportFor(siteId).catch(() => null);
  const { trackingCheck } = await import("../lead-worth");
  const tracking = report ? trackingCheck(report) : null;
  if (!report?.channels) return { ...base, tracking };
  const ad = await adEquivalent(siteId).catch(() => null);
  return {
    ...base,
    analytics: "ready",
    tracking,
    channels: report.channels,
    money: money(report.channels, { ...values, adEquivalent: ad?.value ?? null }),
    adBasis: ad ? { clicks: ad.clicks, priced: ad.priced, estimatedCpc: ad.estimatedCpc } : null,
    brand: await brandTrend(siteId, report.channels.months).catch(() => null),
  };
}

/** The owner's monthly SEO spend and lead value, in USD; empty clears them. */
export async function saveValues(
  user: User & { role: string },
  input: { seoSpend: number | null; leadValue: number | null },
): Promise<void> {
  if (user.role !== "owner") throw new SalesError("Only the account owner can change these.");
  const siteId = await activeSiteId(user.id);
  if (!siteId) throw new SalesError("Add a site first.");
  const ok = (v: number | null) => v === null || (Number.isFinite(v) && v >= 0 && v <= 10_000_000);
  if (!ok(input.seoSpend) || !ok(input.leadValue))
    throw new SalesError("Enter an amount in US dollars.");
  await exec("UPDATE sites SET seo_spend_usd = ?, lead_value_usd = ? WHERE id = ?", [
    input.seoSpend,
    input.leadValue,
    siteId,
  ]);
}
