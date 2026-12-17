// Search Console archive: Google keeps 16 months of data, so the tool keeps
// its own copy for every connected site, on every plan, from the day it
// connects: daily totals, daily clicks by device and by country, and weekly
// snapshots of the top pages and searches. The first run fills the 16 months
// Google still has; after that the hourly job tops up the last 7 days once a
// day (recent days settle over a few days) and adds each finished week.
// Server only. Rules: docs/seo-tool-build-guide.md, section 3.7.
import { createHash } from "node:crypto";
import { exec, first, rows } from "./db.server";
import type { DayRow } from "../progress";
import { day, gsc, LAG_DAYS } from "./search-console.server";

/** How far back Google's data goes, a little under 16 months to stay inside it. */
export const BACKFILL_DAYS = 480;
const TOP_PAGES = 1000;
const TOP_QUERIES = 2000;
const TOP_COUNTRIES = 25;
/** Weekly snapshots filled per site per run, so the first fill spreads over a few hours. */
const WEEKS_PER_RUN = 10;

type Site = { id: number; user_id: number; gsc_property: string };

const query = (s: Site, body: Record<string, unknown>, f: typeof fetch) =>
  gsc(
    Number(s.user_id),
    `/sites/${encodeURIComponent(s.gsc_property)}/searchAnalytics/query`,
    { type: "web", ...body },
    f,
  );

type ApiRow = {
  keys?: string[];
  clicks?: number;
  impressions?: number;
  ctr?: number;
  position?: number;
};

/** All rows for a request, following Search Console's 25,000 row pages (up to 4 pages). */
async function allRows(s: Site, body: Record<string, unknown>, f: typeof fetch): Promise<ApiRow[]> {
  const out: ApiRow[] = [];
  for (let page = 0; page < 4; page++) {
    const r = await query(s, { ...body, rowLimit: 25000, startRow: page * 25000 }, f);
    const list = (r["rows"] ?? []) as ApiRow[];
    out.push(...list);
    if (list.length < 25000) break;
  }
  return out;
}

async function insertMany(sql: string, values: unknown[][], update: string): Promise<void> {
  for (let i = 0; i < values.length; i += 400) {
    const chunk = values.slice(i, i + 400);
    if (!chunk.length) continue;
    const marks = chunk.map((v) => `(${v.map(() => "?").join(", ")})`).join(", ");
    await exec(`${sql} VALUES ${marks} ON DUPLICATE KEY UPDATE ${update}`, chunk.flat());
  }
}

/**
 * The country a site's search impressions come from most over the last 90 days,
 * as a tracked country code, or null. Used as the default country, so no market
 * is assumed (ForgeXD sells worldwide).
 */
export async function mainCountry(siteId: number): Promise<number | null> {
  const { countryForIso3 } = await import("../matrix");
  const list = await rows<{ item: string; n: number }>(
    `SELECT item, SUM(impressions) AS n FROM gsc_daily_split
      WHERE site_id = ? AND dim = 'country' AND day >= UTC_DATE() - INTERVAL 90 DAY
      GROUP BY item ORDER BY n DESC LIMIT 5`,
    [siteId],
  ).catch(() => []);
  for (const r of list) {
    const code = countryForIso3(r.item);
    if (code) return code;
  }
  return null;
}

/** Daily totals, and daily clicks by device and by top country, for a date range. */
async function saveDays(s: Site, start: string, end: string, f: typeof fetch): Promise<number> {
  const [totals, devices, countries] = await Promise.all([
    allRows(s, { startDate: start, endDate: end, dimensions: ["date"] }, f),
    allRows(s, { startDate: start, endDate: end, dimensions: ["date", "device"] }, f),
    allRows(s, { startDate: start, endDate: end, dimensions: ["date", "country"] }, f),
  ]);
  await insertMany(
    "INSERT INTO gsc_daily (site_id, day, clicks, impressions, ctr, position)",
    totals
      .filter((r) => r.keys?.[0])
      .map((r) => [
        s.id,
        r.keys![0],
        Math.round(r.clicks ?? 0),
        Math.round(r.impressions ?? 0),
        Number(r.ctr ?? 0),
        Number(r.position ?? 0),
      ]),
    "clicks = VALUES(clicks), impressions = VALUES(impressions), ctr = VALUES(ctr), position = VALUES(position)",
  );
  // Countries: the ones with the most impressions over the range, so small ones do not fill the table.
  const byCountry = new Map<string, number>();
  for (const r of countries)
    byCountry.set(
      r.keys?.[1] ?? "",
      (byCountry.get(r.keys?.[1] ?? "") ?? 0) + (r.impressions ?? 0),
    );
  const keep = new Set(
    [...byCountry]
      .sort((a, b) => b[1] - a[1])
      .slice(0, TOP_COUNTRIES)
      .map(([c]) => c),
  );
  const split = [
    ...devices.map((r) => ["device", r] as const),
    ...countries.filter((r) => keep.has(r.keys?.[1] ?? "")).map((r) => ["country", r] as const),
  ]
    .filter(([, r]) => r.keys?.[0] && r.keys[1])
    .map(([dim, r]) => [
      s.id,
      r.keys![0],
      dim,
      String(r.keys![1]).toLowerCase().slice(0, 40),
      Math.round(r.clicks ?? 0),
      Math.round(r.impressions ?? 0),
      Number(r.position ?? 0),
    ]);
  await insertMany(
    "INSERT INTO gsc_daily_split (site_id, day, dim, item, clicks, impressions, position)",
    split,
    "clicks = VALUES(clicks), impressions = VALUES(impressions), position = VALUES(position)",
  );
  return totals.length;
}

const hash = (text: string) => createHash("sha1").update(text).digest("hex");

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Mondays of the whole weeks that have settled, oldest first, inside Google's 16 months. */
export function settledWeeks(lastSettled: string, backDays = BACKFILL_DAYS): string[] {
  const d = new Date(`${lastSettled}T00:00:00Z`);
  // The last whole week ends on the Sunday on or before the last settled day.
  const back = d.getUTCDay(); // 0 on Sunday
  const lastSunday = addDays(lastSettled, -back);
  const out: string[] = [];
  for (let monday = addDays(lastSunday, -6); ; monday = addDays(monday, -7)) {
    if (Date.parse(monday) < Date.parse(lastSettled) - backDays * 86_400_000) break;
    out.push(monday);
  }
  return out.reverse();
}

/** Top pages and searches for one week. */
async function saveWeek(s: Site, monday: string, f: typeof fetch): Promise<void> {
  const sunday = addDays(monday, 6);
  for (const [dim, limit] of [
    ["page", TOP_PAGES],
    ["query", TOP_QUERIES],
  ] as const) {
    const r = await query(
      s,
      { startDate: monday, endDate: sunday, dimensions: [dim], rowLimit: limit },
      f,
    );
    const list = ((r["rows"] ?? []) as ApiRow[]).filter((x) => x.keys?.[0]);
    // An empty week still gets a marker row, so it is not asked for again.
    const values = list.length
      ? list.map((x) => {
          const item = String(x.keys![0]).slice(0, 2048);
          return [
            s.id,
            monday,
            dim,
            hash(item),
            item,
            Math.round(x.clicks ?? 0),
            Math.round(x.impressions ?? 0),
            Number(x.position ?? 0),
          ];
        })
      : [[s.id, monday, dim, hash(""), "", 0, 0, 0]];
    await insertMany(
      "INSERT INTO gsc_weekly_rows (site_id, week, dim, item_hash, item, clicks, impressions, position)",
      values,
      "clicks = VALUES(clicks), impressions = VALUES(impressions), position = VALUES(position)",
    );
  }
}

/**
 * One run for one site: the 16 month fill the first time (or after the
 * property changes), the last 7 days once a day, and up to 10 missing weeks.
 */
export async function archiveSite(siteId: number, f: typeof fetch = fetch): Promise<void> {
  const site = await first<Site>(
    "SELECT id, user_id, gsc_property FROM sites WHERE id = ? AND gsc_property IS NOT NULL",
    [siteId],
  );
  if (!site) return;
  const state = await first<{
    property: string;
    backfilled_at: Date | string | null;
    daily_at: Date | string | null;
  }>("SELECT property, backfilled_at, daily_at FROM gsc_archive_state WHERE site_id = ?", [siteId]);
  const lastSettled = day(LAG_DAYS);
  if (!state || state.property !== site.gsc_property || !state.backfilled_at) {
    if (state && state.property !== site.gsc_property) {
      // A different property is different data: start again.
      for (const table of ["gsc_daily", "gsc_daily_split", "gsc_weekly_rows"])
        await exec(`DELETE FROM ${table} WHERE site_id = ?`, [siteId]);
    }
    await exec(
      `INSERT INTO gsc_archive_state (site_id, property) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE property = VALUES(property), backfilled_at = NULL, daily_at = NULL`,
      [siteId, site.gsc_property],
    );
    await saveDays(site, day(LAG_DAYS + BACKFILL_DAYS - 1), lastSettled, f);
    await exec(
      "UPDATE gsc_archive_state SET backfilled_at = UTC_TIMESTAMP(), daily_at = UTC_TIMESTAMP() WHERE site_id = ?",
      [siteId],
    );
    if (!state)
      await (await import("./activity.server")).logAction(Number(site.user_id), "first_sync");
  } else if (!state.daily_at || Date.now() - new Date(state.daily_at).getTime() >= 20 * 3_600_000) {
    // The saved history starts well after Google's 16 months: ask for it all again once a day.
    // Search Console may not have had it the first time (it can lag, or a fill can be cut short);
    // rows already saved are simply updated.
    const start = await archiveStart(siteId);
    const fullFrom = day(LAG_DAYS + BACKFILL_DAYS - 1);
    const short = !start || Date.parse(start) - Date.parse(fullFrom) > 30 * 86_400_000;
    await saveDays(site, short ? fullFrom : day(LAG_DAYS + 6), lastSettled, f);
    await exec("UPDATE gsc_archive_state SET daily_at = UTC_TIMESTAMP() WHERE site_id = ?", [
      siteId,
    ]);
  }
  const have = new Set(
    (
      await rows<{ week: Date | string }>(
        "SELECT DISTINCT week FROM gsc_weekly_rows WHERE site_id = ? AND dim = 'query'",
        [siteId],
      )
    ).map((r) => (r.week instanceof Date ? r.week.toISOString() : String(r.week)).slice(0, 10)),
  );
  // Newest weeks first, so the most useful history arrives first.
  const missing = settledWeeks(lastSettled)
    .filter((w) => !have.has(w))
    .reverse()
    .slice(0, WEEKS_PER_RUN);
  for (const w of missing) await saveWeek(site, w, f);
}

/** Hourly: sites whose daily top up is due or whose weeks are incomplete, oldest first. */
export async function archiveDue(batch = 10, f: typeof fetch = fetch): Promise<void> {
  const { backOff, clearBackOff, notBackedOff } = await import("./job-backoff.server");
  const skip = notBackedOff("archive", "s.id");
  const due = await rows<{ id: number }>(
    `SELECT s.id FROM sites s
       JOIN google_connections g ON g.user_id = s.user_id
       LEFT JOIN gsc_archive_state a ON a.site_id = s.id
       ${skip.join}
      WHERE s.gsc_property IS NOT NULL AND ${skip.where}
      ORDER BY a.daily_at IS NOT NULL, a.daily_at LIMIT ?`,
    [batch],
  );
  for (const s of due) {
    const ok = await archiveSite(Number(s.id), f).then(
      () => true,
      (error) => {
        const name = error instanceof Error ? error.constructor.name : "";
        // Lost access is the user's to fix in the app; anything else is logged.
        if (name !== "GscError")
          console.error(`Search Console archive for site ${s.id} failed:`, error);
        return false;
      },
    );
    // A site that keeps failing waits, so it cannot take every slot each hour.
    if (ok) await clearBackOff("archive", Number(s.id));
    else await backOff("archive", Number(s.id));
  }
}

export type ArchiveDay = DayRow & { ctr: number; position: number };

/** Saved daily totals from a date, oldest first. */
export async function dailyTotals(siteId: number, from: string): Promise<ArchiveDay[]> {
  const list = await rows<{
    day: Date | string;
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
  }>(
    "SELECT day, clicks, impressions, ctr, position FROM gsc_daily WHERE site_id = ? AND day >= ? ORDER BY day",
    [siteId, from],
  );
  return list.map((r) => ({
    date: (r.day instanceof Date ? r.day.toISOString() : String(r.day)).slice(0, 10),
    clicks: Number(r.clicks),
    impressions: Number(r.impressions),
    ctr: Number(r.ctr),
    position: Number(r.position),
  }));
}

/** Clicks and impressions by device or country over a range. */
export async function splitTotals(
  siteId: number,
  dim: "device" | "country",
  start: string,
  end: string,
): Promise<Array<{ item: string; clicks: number; impressions: number }>> {
  const list = await rows<{ item: string; clicks: number; impressions: number }>(
    `SELECT item, SUM(clicks) AS clicks, SUM(impressions) AS impressions FROM gsc_daily_split
      WHERE site_id = ? AND dim = ? AND day BETWEEN ? AND ? GROUP BY item ORDER BY clicks DESC`,
    [siteId, dim, start, end],
  );
  return list.map((r) => ({
    item: r.item,
    clicks: Number(r.clicks),
    impressions: Number(r.impressions),
  }));
}

/** The first saved day for a site, or null. */
export async function archiveStart(siteId: number): Promise<string | null> {
  const r = await first<{ d: Date | string | null }>(
    "SELECT MIN(day) AS d FROM gsc_daily WHERE site_id = ?",
    [siteId],
  );
  return r?.d ? (r.d instanceof Date ? r.d.toISOString() : String(r.d)).slice(0, 10) : null;
}
