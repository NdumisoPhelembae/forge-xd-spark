// What each page earns, from the saved weekly Search Console history
// (gsc-archive.server.ts): clicks, impressions and position per page and per
// search over recent weeks. Shared by This week, the page profile, the site
// audit sorted by what earns, and measuring done actions. Server only.
import { rows } from "./db.server";

export type Totals = { clicks: number; impressions: number; position: number };

/** A page address as one key: no protocol, no www, no trailing slash, lower case host. */
export function pageKey(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, "") : "/";
    return `${u.hostname.replace(/^www\./, "").toLowerCase()}${path}${u.search}`;
  } catch {
    return url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");
  }
}

/** The path of a page address, as Google Analytics reports it (no trailing slash). */
export function pathKey(url: string): string {
  try {
    const p = new URL(url).pathname;
    return p.length > 1 ? p.replace(/\/+$/, "") : "/";
  } catch {
    return url.length > 1 ? url.replace(/\/+$/, "") : url;
  }
}

/** The Mondays of the last saved weeks, newest first. */
export async function lastWeeks(siteId: number, n: number): Promise<string[]> {
  const list = await rows<{ week: Date | string }>(
    "SELECT DISTINCT week FROM gsc_weekly_rows WHERE site_id = ? AND dim = 'page' ORDER BY week DESC LIMIT ?",
    [siteId, n],
  );
  return list.map((r) =>
    (r.week instanceof Date ? r.week.toISOString() : String(r.week)).slice(0, 10),
  );
}

/** Totals per page or search over weeks, keyed by pageKey for pages and lower case for searches. */
export async function totalsOver(
  siteId: number,
  dim: "page" | "query",
  weeks: string[],
): Promise<Map<string, Totals & { item: string }>> {
  const out = new Map<string, Totals & { item: string; pw: number }>();
  if (!weeks.length) return new Map();
  const list = await rows<{ item: string; clicks: number; impressions: number; position: number }>(
    `SELECT item, clicks, impressions, position FROM gsc_weekly_rows
      WHERE site_id = ? AND dim = ? AND item <> '' AND week IN (${weeks.map(() => "?").join(",")})`,
    [siteId, dim, ...weeks],
  );
  for (const r of list) {
    const key = dim === "page" ? pageKey(r.item) : r.item.toLowerCase();
    // Google reports jump links (#section) as their own rows: they are the same page.
    const item = dim === "page" ? r.item.replace(/#.*$/, "") : r.item;
    const t = out.get(key) ?? { item, clicks: 0, impressions: 0, position: 0, pw: 0 };
    t.clicks += Number(r.clicks);
    t.impressions += Number(r.impressions);
    t.pw += Number(r.position) * Number(r.impressions);
    out.set(key, t);
  }
  return new Map(
    [...out].map(([k, t]) => [
      k,
      {
        item: t.item,
        clicks: t.clicks,
        impressions: t.impressions,
        position: t.impressions ? t.pw / t.impressions : 0,
      },
    ]),
  );
}

/** Clicks a month per page, from the last 4 saved weeks. */
export async function pageClicksMonthly(siteId: number): Promise<Map<string, number>> {
  const weeks = await lastWeeks(siteId, 4);
  const totals = await totalsOver(siteId, "page", weeks);
  const scale = weeks.length ? 30.4 / (weeks.length * 7) : 0;
  return new Map([...totals].map(([k, t]) => [k, Math.round(t.clicks * scale)]));
}

/** Weekly totals for one page or one search, oldest first. */
export async function weeklyFor(
  siteId: number,
  dim: "page" | "query",
  item: string,
): Promise<Array<Totals & { week: string }>> {
  const list = await rows<{
    week: Date | string;
    item: string;
    clicks: number;
    impressions: number;
    position: number;
  }>(
    `SELECT week, item, clicks, impressions, position FROM gsc_weekly_rows
      WHERE site_id = ? AND dim = ? AND item_hash IN (SHA1(?), SHA1(?), SHA1(?)) ORDER BY week`,
    dim === "page"
      ? [
          siteId,
          dim,
          item,
          item.endsWith("/") ? item.slice(0, -1) : `${item}/`,
          item.replace("://", "://www."),
        ]
      : [siteId, dim, item, item.toLowerCase(), item],
  );
  const byWeek = new Map<string, Totals & { week: string; pw: number }>();
  for (const r of list) {
    const week = (r.week instanceof Date ? r.week.toISOString() : String(r.week)).slice(0, 10);
    const t = byWeek.get(week) ?? { week, clicks: 0, impressions: 0, position: 0, pw: 0 };
    t.clicks += Number(r.clicks);
    t.impressions += Number(r.impressions);
    t.pw += Number(r.position) * Number(r.impressions);
    byWeek.set(week, t);
  }
  return [...byWeek.values()].map((t) => ({
    week: t.week,
    clicks: t.clicks,
    impressions: t.impressions,
    position: t.impressions ? t.pw / t.impressions : 0,
  }));
}
