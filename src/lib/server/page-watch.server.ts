// The weekly page watcher (Starter and above, with Search Console connected).
// Each week it checks the site's top pages by clicks, records what changed,
// and 14 days later lines every change up with the page's clicks before and
// after. Internal links pointing to a page are compared at each site audit
// crawl. Server only.
import { exec, first, rows } from "./db.server";
import { fetchOnce } from "../page-fetch.server";
import { diffSnapshots, inboundChanges, snapshotPage, type Snapshot } from "../page-changes";
import { planFor, type PlanId } from "../plans";
import { day, gsc, LAG_DAYS } from "./search-console.server";

/** Days of clicks on each side of a change. */
export const CHANGE_WINDOW_DAYS = 14;

type Fetcher = (url: string) => ReturnType<typeof fetchOnce>;

const short = (s: string) => s.slice(0, 1000);

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The site's top pages by clicks over the last 28 settled days. */
async function topPages(
  userId: number,
  property: string,
  limit: number,
  f: typeof fetch,
): Promise<string[]> {
  const result = await gsc(
    userId,
    `/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
    {
      startDate: day(LAG_DAYS + 27),
      endDate: day(LAG_DAYS),
      type: "web",
      dimensions: ["page"],
      rowLimit: limit,
    },
    f,
  );
  return ((result["rows"] ?? []) as Array<{ keys?: string[] }>)
    .map((r) => String(r.keys?.[0] ?? ""))
    .filter((u) => /^https?:\/\//.test(u) && !u.includes("#"))
    .slice(0, limit);
}

/** Checks one page now: status, redirect and what the page says. */
async function check(url: string, fetcher: Fetcher): Promise<Snapshot | null> {
  const res = await fetcher(url);
  if (!res.ok) return null; // could not connect: try again next week, record nothing
  return snapshotPage(res.body, url, res.status, res.location);
}

/** Records changes, flagging title and meta changes that the CTR log already holds. */
async function record(
  siteId: number,
  url: string,
  changes: Array<{ field: string; old: string; new: string }>,
  source: "watch" | "crawl",
): Promise<number> {
  if (!changes.length) return 0;
  const today = day(0);
  const logged = await first<{ n: number }>(
    `SELECT COUNT(*) AS n FROM ctr_tests WHERE site_id = ? AND page_url = ?
      AND started_on >= ? - INTERVAL 10 DAY`,
    [siteId, url, today],
  );
  for (const c of changes)
    await exec(
      `INSERT INTO page_changes (site_id, url, field, old_value, new_value, detected_on, source, in_ctr_log)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        siteId,
        url.slice(0, 700),
        c.field,
        short(c.old),
        short(c.new),
        today,
        source,
        (c.field === "title" || c.field === "meta") && Number(logged?.n ?? 0) > 0 ? 1 : 0,
      ],
    );
  return changes.length;
}

/** One site's weekly check. Returns how many changes were found. */
export async function watchSite(
  site: { id: number; user_id: number; gsc_property: string; plan: PlanId },
  f: typeof fetch = fetch,
  fetcher: Fetcher = fetchOnce,
): Promise<number> {
  const limit = planFor(site.plan).limits.watchPages;
  if (!limit) return 0;
  const urls = await topPages(Number(site.user_id), site.gsc_property, limit, f);
  const known = new Map(
    (
      await rows<{ url: string; snapshot: string }>(
        "SELECT url, snapshot FROM page_watch WHERE site_id = ?",
        [site.id],
      )
    ).map((r) => [r.url, JSON.parse(r.snapshot) as Snapshot]),
  );
  let found = 0;
  for (const url of urls) {
    const now = await check(url, fetcher);
    if (!now) continue;
    const before = known.get(url.slice(0, 700));
    // The first check is the baseline: nothing to compare yet.
    if (before) found += await record(Number(site.id), url, diffSnapshots(before, now), "watch");
    await exec(
      `INSERT INTO page_watch (site_id, url, snapshot, checked_at) VALUES (?, ?, ?, UTC_TIMESTAMP())
        ON DUPLICATE KEY UPDATE snapshot = VALUES(snapshot), checked_at = VALUES(checked_at)`,
      [site.id, url.slice(0, 700), JSON.stringify(now)],
    );
  }
  // Pages that left the top list stop being watched.
  if (urls.length)
    await exec(
      `DELETE FROM page_watch WHERE site_id = ? AND url NOT IN (${urls.map(() => "?").join(",")})`,
      [site.id, ...urls.map((u) => u.slice(0, 700))],
    );
  await exec("UPDATE sites SET watch_checked_at = UTC_TIMESTAMP() WHERE id = ?", [site.id]);
  return found;
}

/** At each crawl: internal links pointing to pages, against the previous crawl. */
export async function recordInboundChanges(
  siteId: number,
  before: Array<{ u: string; l: number[] }>,
  after: Array<{ u: string; l: number[] }>,
): Promise<number> {
  let found = 0;
  for (const c of inboundChanges(before, after))
    found += await record(
      siteId,
      c.url,
      [{ field: "links_in", old: String(c.old), new: String(c.new) }],
      "crawl",
    );
  return found;
}

/** Totals for one page over a date range. */
async function pageTotals(
  userId: number,
  property: string,
  url: string,
  startDate: string,
  endDate: string,
  f: typeof fetch,
): Promise<{ clicks: number; impressions: number; position: number }> {
  const result = await gsc(
    userId,
    `/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
    {
      startDate,
      endDate,
      type: "web",
      dimensionFilterGroups: [
        { filters: [{ dimension: "page", operator: "equals", expression: url }] },
      ],
    },
    f,
  );
  const r = ((result["rows"] ?? []) as Array<Record<string, number>>)[0];
  return {
    clicks: Math.round(r?.["clicks"] ?? 0),
    impressions: Math.round(r?.["impressions"] ?? 0),
    position: Number(r?.["position"] ?? 0),
  };
}

/** Changes whose 14 days after (plus the data lag) are over get their before and after clicks. */
export async function measureChanges(limit = 40, f: typeof fetch = fetch): Promise<number> {
  const due = await rows<{
    url: string;
    site_id: number;
    detected_on: Date | string;
    user_id: number;
    gsc_property: string;
  }>(
    `SELECT DISTINCT c.url, c.site_id, c.detected_on, s.user_id, s.gsc_property
       FROM page_changes c JOIN sites s ON s.id = c.site_id
      WHERE c.measured_at IS NULL AND s.gsc_property IS NOT NULL AND c.detected_on <= ?
      ORDER BY c.detected_on LIMIT ?`,
    [day(LAG_DAYS + CHANGE_WINDOW_DAYS), limit],
  );
  let measured = 0;
  for (const d of due) {
    const on =
      d.detected_on instanceof Date
        ? d.detected_on.toISOString().slice(0, 10)
        : String(d.detected_on).slice(0, 10);
    try {
      const [before, after] = await Promise.all([
        pageTotals(
          Number(d.user_id),
          d.gsc_property,
          d.url,
          addDays(on, -CHANGE_WINDOW_DAYS),
          addDays(on, -1),
          f,
        ),
        pageTotals(
          Number(d.user_id),
          d.gsc_property,
          d.url,
          on,
          addDays(on, CHANGE_WINDOW_DAYS - 1),
          f,
        ),
      ]);
      await exec(
        `UPDATE page_changes SET before_clicks = ?, before_impressions = ?, before_position = ?,
            after_clicks = ?, after_impressions = ?, after_position = ?, measured_at = UTC_TIMESTAMP()
          WHERE site_id = ? AND url = ? AND detected_on = ? AND measured_at IS NULL`,
        [
          before.clicks,
          before.impressions,
          before.position,
          after.clicks,
          after.impressions,
          after.position,
          d.site_id,
          d.url,
          on,
        ],
      );
      measured += 1;
    } catch (error) {
      console.error(`Measuring page changes for ${d.url} failed:`, error);
    }
  }
  return measured;
}

/** Hourly from the scheduler: sites due their weekly check, a few at a time. */
export async function watchDue(batch = 10): Promise<void> {
  const due = await rows<{ id: number; user_id: number; gsc_property: string; plan: PlanId }>(
    `SELECT s.id, s.user_id, s.gsc_property, u.plan FROM sites s JOIN users u ON u.id = s.user_id
      WHERE s.gsc_property IS NOT NULL AND u.plan <> 'free'
        AND (s.watch_checked_at IS NULL OR s.watch_checked_at < UTC_TIMESTAMP() - INTERVAL 7 DAY)
      ORDER BY s.watch_checked_at IS NOT NULL, s.watch_checked_at LIMIT ?`,
    [batch],
  );
  for (const site of due) {
    try {
      await watchSite(site);
    } catch (error) {
      const { alert } = await import("./mail.server");
      await alert(
        "page_watch",
        "A weekly page change check failed",
        `Site ${site.id}: ${String(error instanceof Error ? error.message : error)}`,
      );
      // Try again next week rather than every hour.
      await exec("UPDATE sites SET watch_checked_at = UTC_TIMESTAMP() WHERE id = ?", [site.id]);
    }
  }
  await measureChanges();
}

export type PageChange = {
  id: number;
  url: string;
  field: string;
  old: string;
  new: string;
  detectedOn: string;
  source: "watch" | "crawl";
  inCtrLog: boolean;
  before: { clicks: number; impressions: number; position: number } | null;
  after: { clicks: number; impressions: number; position: number } | null;
  measureOn: string;
};

export type ChangesState = {
  available: boolean;
  connected: boolean;
  watched: number;
  limit: number;
  lastCheck: string | null;
  changes: PageChange[];
};

export async function changesState(
  userId: number,
  plan: PlanId,
  siteId: number | null,
): Promise<ChangesState> {
  const limit = planFor(plan).limits.watchPages;
  const empty = {
    available: limit > 0,
    connected: false,
    watched: 0,
    limit,
    lastCheck: null,
    changes: [],
  };
  if (!siteId) return empty;
  const site = await first<{ gsc_property: string | null; watch_checked_at: Date | string | null }>(
    "SELECT gsc_property, watch_checked_at FROM sites WHERE id = ? AND user_id = ?",
    [siteId, userId],
  );
  if (!site) return empty;
  const watched = await first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM page_watch WHERE site_id = ?",
    [siteId],
  );
  const list = await rows<Record<string, unknown>>(
    "SELECT * FROM page_changes WHERE site_id = ? ORDER BY detected_on DESC, id DESC LIMIT 200",
    [siteId],
  );
  const iso = (v: unknown) =>
    v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
  const metrics = (c: unknown, i: unknown, p: unknown) =>
    i === null || i === undefined
      ? null
      : { clicks: Number(c ?? 0), impressions: Number(i), position: Number(p ?? 0) };
  return {
    available: limit > 0,
    connected: Boolean(site.gsc_property),
    watched: Number(watched?.n ?? 0),
    limit,
    lastCheck: site.watch_checked_at ? new Date(site.watch_checked_at).toISOString() : null,
    changes: list.map((r) => ({
      id: Number(r["id"]),
      url: String(r["url"]),
      field: String(r["field"]),
      old: String(r["old_value"]),
      new: String(r["new_value"]),
      detectedOn: iso(r["detected_on"]),
      source: r["source"] === "crawl" ? "crawl" : "watch",
      inCtrLog: Boolean(r["in_ctr_log"]),
      before: metrics(r["before_clicks"], r["before_impressions"], r["before_position"]),
      after: metrics(r["after_clicks"], r["after_impressions"], r["after_position"]),
      measureOn: addDays(iso(r["detected_on"]), CHANGE_WINDOW_DAYS + LAG_DAYS),
    })),
  };
}
