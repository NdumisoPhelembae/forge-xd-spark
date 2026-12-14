// Search Console trends for a site: the last 28 settled days against the 28
// before, by query and by page, turned into quick ranking wins, pages losing
// clicks and rising searches (src/lib/seo-insights.ts). Starter and above
// with Search Console connected. Refreshed weekly by the hourly job, and by
// hand once a day. Only the latest result per site is kept. Server only.
import { exec, first, rows } from "./db.server";
import { planFor, type PlanId } from "../plans";
import {
  addLinkSuggestions,
  computeTrends,
  landingPages,
  pagesToInspect,
  type GscRow,
  type InventoryPage,
  type QueryPage,
  type Trends,
} from "../seo-insights";
import { brandFromUrl, parseBrandTerms } from "../visibility-gap";
import { brandRegex, brandSearch, toWeeks, type DayRow } from "../progress";
import { latestGapReport } from "./reports.server";
import { day, gsc, GscError, LAG_DAYS, liveSite } from "./search-console.server";

export const TRENDS_DAYS = 28;
export const TRENDS_REFRESH_DAYS = 7;
/** Free plans refresh once a month (Ndumiso, 4 December 2026). */
export const FREE_REFRESH_DAYS = 30;

export function trendsRefreshDays(plan: PlanId): number {
  return plan === "free" ? FREE_REFRESH_DAYS : TRENDS_REFRESH_DAYS;
}
const ROWS = 25000;

export function trendsAvailable(_plan: PlanId): boolean {
  // Opportunities run on Search Console alone (no paid data), so every plan has them.
  // Free refreshes monthly, paid plans weekly (trendsRefreshDays).
  return true;
}

export type StoredTrends = { trends: Trends; fetchedAt: string };

/** Query and page pairs for the current window, to know which page ranks for each search. */
async function pairs(
  userId: number,
  property: string,
  startDate: string,
  endDate: string,
  fetcher: typeof fetch,
): Promise<Array<QueryPage & { clicks: number; position: number }>> {
  const result = await gsc(
    userId,
    `/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
    { startDate, endDate, type: "web", dimensions: ["query", "page"], rowLimit: ROWS },
    fetcher,
  );
  return (
    (result["rows"] ?? []) as Array<{
      keys?: string[];
      impressions?: number;
      clicks?: number;
      position?: number;
    }>
  )
    .filter((r) => r.keys?.[0] && r.keys[1])
    .map((r) => ({
      query: String(r.keys![0]).slice(0, 300),
      page: String(r.keys![1]).slice(0, 2048),
      impressions: Math.round(r.impressions ?? 0),
      clicks: Math.round(r.clicks ?? 0),
      position: Number(r.position ?? 0),
    }));
}

/** Search Console totals by day, optionally only for searches matching a pattern. */
async function byDay(
  userId: number,
  property: string,
  startDate: string,
  endDate: string,
  fetcher: typeof fetch,
  queryRegex?: string | null,
): Promise<DayRow[]> {
  const result = await gsc(
    userId,
    `/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
    {
      startDate,
      endDate,
      type: "web",
      dimensions: ["date"],
      rowLimit: ROWS,
      ...(queryRegex
        ? {
            dimensionFilterGroups: [
              {
                filters: [
                  { dimension: "query", operator: "includingRegex", expression: queryRegex },
                ],
              },
            ],
          }
        : {}),
    },
    fetcher,
  );
  return (
    (result["rows"] ?? []) as Array<{ keys?: string[]; clicks?: number; impressions?: number }>
  )
    .filter((r) => r.keys?.[0])
    .map((r) => ({
      date: String(r.keys![0]),
      clicks: Math.round(r.clicks ?? 0),
      impressions: Math.round(r.impressions ?? 0),
    }));
}

/** 16 months of daily data, as far back as Search Console keeps it. */
export const HISTORY_DAYS = 480;

async function inventoryFor(siteId: number): Promise<InventoryPage[]> {
  const row = await first<{ data: string }>("SELECT data FROM site_pages WHERE site_id = ?", [
    siteId,
  ]);
  try {
    return row ? (JSON.parse(row.data) as InventoryPage[]) : [];
  } catch {
    return [];
  }
}

async function pull(
  userId: number,
  property: string,
  dimension: "query" | "page",
  startDate: string,
  endDate: string,
  fetcher: typeof fetch,
): Promise<GscRow[]> {
  const result = await gsc(
    userId,
    `/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
    { startDate, endDate, type: "web", dimensions: [dimension], rowLimit: ROWS },
    fetcher,
  );
  return (
    (result["rows"] ?? []) as Array<{
      keys?: string[];
      clicks?: number;
      impressions?: number;
      position?: number;
    }>
  )
    .filter((r) => r.keys?.[0])
    .map((r) => ({
      key: String(r.keys![0]).slice(0, 2048),
      clicks: Math.round(r.clicks ?? 0),
      impressions: Math.round(r.impressions ?? 0),
      position: Number(r.position ?? 0),
    }));
}

export async function refreshTrends(
  userId: number,
  plan: PlanId,
  siteId?: number | null,
  fetcher: typeof fetch = fetch,
): Promise<StoredTrends> {
  if (!trendsAvailable(plan))
    throw new GscError("Opportunities are on Starter and above.", "limit");
  const site = await liveSite(userId, siteId);
  if (!site?.gsc_property)
    throw new GscError("Connect Search Console and choose your property first.", "not_connected");
  const end = LAG_DAYS;
  const window = {
    start: day(end + TRENDS_DAYS - 1),
    end: day(end),
    previousStart: day(end + TRENDS_DAYS * 2 - 1),
    previousEnd: day(end + TRENDS_DAYS),
  };
  const report = await latestGapReport(userId, Number(site.id));
  const brandTerms =
    report && report.site.id === Number(site.id)
      ? report.settings.brandTerms
      : parseBrandTerms(brandFromUrl(site.url));
  const p = site.gsc_property;
  const [queriesNow, queriesBefore, pagesNow, pagesBefore, queryPages] = await Promise.all([
    pull(userId, p, "query", window.start, window.end, fetcher),
    pull(userId, p, "query", window.previousStart, window.previousEnd, fetcher),
    pull(userId, p, "page", window.start, window.end, fetcher),
    pull(userId, p, "page", window.previousStart, window.previousEnd, fetcher),
    pairs(userId, p, window.start, window.end, fetcher),
  ]);
  const base = computeTrends({
    window,
    queriesNow,
    queriesBefore,
    pagesNow,
    pagesBefore,
    brandTerms,
  });
  // Progress tab: 16 months of weekly clicks, and brand searches by month.
  const regex = brandRegex(brandTerms);
  const [days, brandDays] = await Promise.all([
    byDay(userId, p, day(end + HISTORY_DAYS - 1), window.end, fetcher),
    regex
      ? byDay(userId, p, day(end + HISTORY_DAYS - 1), window.end, fetcher, regex)
      : Promise.resolve([] as DayRow[]),
  ]);
  const inventory = await inventoryFor(Number(site.id));
  const quickWins = addLinkSuggestions(base.quickWins, queryPages, inventory);
  const trends: Trends = {
    ...base,
    quickWins,
    inspect: pagesToInspect(inventory, pagesNow, quickWins),
    // Pages for the gap report's top five keywords, so missed clicks can be priced in leads.
    landing: landingPages(
      queryPages,
      (report && report.site.id === Number(site.id) ? report.rows : [])
        .filter((r) => r.position <= 5.5)
        .map((r) => r.query),
    ),
    weekly: toWeeks(days),
    ...(regex
      ? {
          brand: brandSearch({
            terms: brandTerms,
            days: brandDays,
            queriesNow,
            queriesBefore,
            totalClicksNow: base.now.clicks,
          }),
        }
      : {}),
  };
  await exec(
    `INSERT INTO gsc_trends (site_id, data, fetched_at) VALUES (?, ?, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE data = VALUES(data), fetched_at = VALUES(fetched_at)`,
    [site.id, JSON.stringify(trends)],
  );
  return { trends, fetchedAt: new Date().toISOString() };
}

export async function latestTrends(siteId: number): Promise<StoredTrends | null> {
  const row = await first<{ data: string; fetched_at: Date | string }>(
    "SELECT data, fetched_at FROM gsc_trends WHERE site_id = ?",
    [siteId],
  );
  if (!row) return null;
  try {
    return {
      trends: JSON.parse(row.data) as Trends,
      fetchedAt: new Date(row.fetched_at).toISOString(),
    };
  } catch {
    return null;
  }
}

/** Weekly refresh for connected sites (monthly on Free), oldest first. */
export async function refreshDueTrends(batch = 20, fetcher: typeof fetch = fetch): Promise<void> {
  const { backOff, clearBackOff, notBackedOff } = await import("./job-backoff.server");
  const skip = notBackedOff("trends", "s.id");
  const due = await rows<{ id: number; user_id: number; plan: string }>(
    `SELECT s.id, s.user_id, u.plan FROM sites s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN gsc_trends t ON t.site_id = s.id
       ${skip.join}
      WHERE s.gsc_property IS NOT NULL AND ${skip.where}
        AND (t.fetched_at IS NULL OR t.fetched_at < UTC_TIMESTAMP() - INTERVAL
             (CASE WHEN u.plan = 'free' THEN ? ELSE ? END) DAY)
      ORDER BY t.fetched_at IS NOT NULL, t.fetched_at
      LIMIT ?`,
    [FREE_REFRESH_DAYS, TRENDS_REFRESH_DAYS, batch],
  );
  for (const d of due) {
    const plan = planFor(d.plan).id;
    if (!trendsAvailable(plan)) {
      await backOff("trends", Number(d.id), 7 * 24);
      continue;
    }
    const ok = await refreshTrends(Number(d.user_id), plan, Number(d.id), fetcher).then(
      () => true,
      (error) => {
        if (!(error instanceof GscError)) console.error("Search Console trends failed:", error);
        return false;
      },
    );
    // A site that keeps failing waits, so it cannot take every slot each hour.
    if (ok) await clearBackOff("trends", Number(d.id));
    else await backOff("trends", Number(d.id));
  }
}
