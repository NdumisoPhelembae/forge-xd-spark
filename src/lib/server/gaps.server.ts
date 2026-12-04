// Gap tracker and content calendar (SOP-002), per site. Pro and above.
// Server only.
import { exec, first, rows } from "./db.server";
import { fetchPublicPage } from "../page-fetch.server";
import {
  cleanCalendarInput,
  cleanLogInput,
  findCovered,
  gapScore,
  sitemapLocs,
  type CalendarItem,
  type LogEntry,
} from "../gaps";
import { planFor, type PlanId } from "../plans";
import { activeSiteId } from "./sites.server";

export class GapError extends Error {}

const INVENTORY_DAYS = 7;
const MAX_PAGES = 5000;
const MAX_SITEMAPS = 12;
const MAX_LOG = 2000;
const MAX_CALENDAR = 1000;

type User = { id: number; plan: PlanId };

export function gapsAvailable(plan: PlanId): boolean {
  return planFor(plan).limits.gapTracker;
}

async function siteFor(user: User): Promise<{ id: number; url: string }> {
  if (!gapsAvailable(user.plan))
    throw new GapError("The gap tracker and content calendar are on Pro and above.");
  const id = await activeSiteId(user.id);
  const site = id
    ? await first<{ id: number; url: string }>("SELECT id, url FROM sites WHERE id = ?", [id])
    : null;
  if (!site) throw new GapError("Add a site first.");
  return { id: Number(site.id), url: site.url };
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function isoDay(v: Date | string | null): string | null {
  if (!v) return null;
  if (typeof v === "string") return v.slice(0, 10);
  return new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())).toISOString().slice(0, 10);
}

// ---------- content inventory (SOP-002 step 9) ----------

export type Inventory = { pages: string[]; fetchedAt: string | null; note: string };

/** Reads the site's sitemaps for its list of pages. */
export async function readSitemaps(
  siteUrl: string,
  fetcher = fetchPublicPage,
): Promise<{ pages: string[]; note: string }> {
  const origin = `https://${siteUrl.replace(/^https?:\/\//, "").split("/")[0]}`;
  const pages = new Set<string>();
  const queue: string[] = [];
  // The first root sitemap that answers is used; the others are fallbacks.
  for (const root of ["/sitemap.xml", "/sitemap_index.xml", "/wp-sitemap.xml"]) {
    const res = await fetcher(origin + root, { checkOgImage: false, xml: true });
    if (!res.ok) continue;
    const locs = sitemapLocs(res.html);
    if (!locs.pages.length && !locs.sitemaps.length) continue;
    locs.pages.forEach((p) => pages.add(p));
    queue.push(...locs.sitemaps);
    break;
  }
  const seen = new Set<string>();
  // Child sitemaps: skip image and video ones, they add no pages.
  while (queue.length && seen.size < MAX_SITEMAPS && pages.size < MAX_PAGES) {
    const next = queue.shift()!;
    if (seen.has(next) || /image|video/i.test(next)) continue;
    seen.add(next);
    const res = await fetcher(next, { checkOgImage: false, xml: true });
    if (!res.ok) continue;
    const locs = sitemapLocs(res.html);
    for (const p of locs.pages) {
      if (pages.size >= MAX_PAGES) break;
      pages.add(p);
    }
    queue.push(...locs.sitemaps);
  }
  return {
    pages: [...pages],
    note: pages.size
      ? `${pages.size} page${pages.size === 1 ? "" : "s"} found in the sitemap.`
      : "No sitemap was found at /sitemap.xml, /sitemap_index.xml or /wp-sitemap.xml, so only your Search Console searches are checked.",
  };
}

export async function inventoryFor(
  site: { id: number; url: string },
  refresh = false,
  fetcher = fetchPublicPage,
): Promise<Inventory> {
  const row = await first<{ pages: string; note: string; fetched_at: Date | string }>(
    "SELECT pages, note, fetched_at FROM site_inventory WHERE site_id = ?",
    [site.id],
  );
  const fresh =
    row && Date.now() - new Date(row.fetched_at).getTime() < INVENTORY_DAYS * 24 * 3600 * 1000;
  if (row && fresh && !refresh) {
    return {
      pages: JSON.parse(row.pages) as string[],
      fetchedAt: new Date(row.fetched_at).toISOString(),
      note: row.note,
    };
  }
  const read = await readSitemaps(site.url, fetcher);
  await exec(
    `INSERT INTO site_inventory (site_id, pages, note, fetched_at) VALUES (?, ?, ?, UTC_TIMESTAMP())
      ON DUPLICATE KEY UPDATE pages = VALUES(pages), note = VALUES(note), fetched_at = VALUES(fetched_at)`,
    [site.id, JSON.stringify(read.pages), read.note.slice(0, 300)],
  );
  return { pages: read.pages, fetchedAt: new Date().toISOString(), note: read.note };
}

async function rankingQueries(userId: number, siteId: number) {
  const { latestGapReport } = await import("./reports.server");
  const report = await latestGapReport(userId, siteId);
  return (report?.rows ?? []).map((r) => ({ query: r.query, position: r.position }));
}

export async function coverageFor(user: User, site: { id: number; url: string }, topic: string) {
  const [inventory, queries] = await Promise.all([
    inventoryFor(site).catch(() => ({ pages: [] as string[] })),
    rankingQueries(user.id, site.id),
  ]);
  return findCovered(topic, inventory.pages, queries);
}

// ---------- listening log ----------

type LogRow = {
  id: number;
  logged_on: Date | string;
  platform: string;
  source: string;
  topic: string;
  type: string;
  angle: string;
  volume: number | null;
  pain: number | null;
  coverage: number | null;
  covered_by: string | null;
  calendar_id: number | null;
};

function toLog(r: LogRow): LogEntry {
  let covered: string[] = [];
  try {
    covered = JSON.parse(r.covered_by ?? "[]") as string[];
  } catch {
    /* ignore */
  }
  return {
    id: Number(r.id),
    loggedOn: isoDay(r.logged_on) ?? today(),
    platform: r.platform,
    source: r.source,
    topic: r.topic,
    type: r.type as LogEntry["type"],
    angle: r.angle,
    volume: r.volume === null ? null : Number(r.volume),
    pain: r.pain === null ? null : Number(r.pain),
    coverage: r.coverage === null ? null : Number(r.coverage),
    coveredBy: covered,
    calendarId: r.calendar_id === null ? null : Number(r.calendar_id),
  };
}

export async function listLog(user: User): Promise<LogEntry[]> {
  const site = await siteFor(user);
  const list = await rows<LogRow>(
    `SELECT l.*, (SELECT MIN(c.id) FROM calendar_items c WHERE c.log_id = l.id) AS calendar_id
       FROM listening_log l WHERE l.site_id = ? AND l.user_id = ?
      ORDER BY l.logged_on DESC, l.id DESC LIMIT ${MAX_LOG}`,
    [site.id, user.id],
  );
  return list.map(toLog);
}

export async function addLog(user: User, input: unknown): Promise<LogEntry> {
  return addLogForSite(user, await siteFor(user), input);
}

/** Logs an entry for a given site (used by the weekly social listening job too). */
export async function addLogForSite(
  user: User,
  site: { id: number; url: string },
  input: unknown,
): Promise<LogEntry> {
  const clean = cleanLogInput(input, today());
  if (!clean) throw new GapError("Enter the topic or question.");
  const count = await first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM listening_log WHERE site_id = ?",
    [site.id],
  );
  if (Number(count?.n ?? 0) >= MAX_LOG)
    throw new GapError(`The log holds ${MAX_LOG} entries per site. Delete old ones to add more.`);
  const covered =
    clean.type === "Gap" || clean.type === "Audience question"
      ? await coverageFor(user, site, clean.topic)
      : [];
  const result = await exec(
    `INSERT INTO listening_log (user_id, site_id, logged_on, platform, source, topic, type, angle, volume, pain, coverage, covered_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      user.id,
      site.id,
      clean.loggedOn,
      clean.platform,
      clean.source,
      clean.topic,
      clean.type,
      clean.angle,
      clean.volume,
      clean.pain,
      clean.coverage,
      JSON.stringify(covered),
    ],
  );
  return { ...clean, id: Number(result.insertId), coveredBy: covered, calendarId: null };
}

export async function updateLog(user: User, id: number, input: unknown): Promise<void> {
  const site = await siteFor(user);
  const clean = cleanLogInput(input, today());
  if (!clean) throw new GapError("Enter the topic or question.");
  const old = await first<{ topic: string }>(
    "SELECT topic FROM listening_log WHERE id = ? AND user_id = ? AND site_id = ?",
    [id, user.id, site.id],
  );
  if (!old) throw new GapError("That entry was not found.");
  const recheck =
    old.topic !== clean.topic && (clean.type === "Gap" || clean.type === "Audience question");
  const covered = recheck ? JSON.stringify(await coverageFor(user, site, clean.topic)) : null;
  await exec(
    `UPDATE listening_log SET logged_on = ?, platform = ?, source = ?, topic = ?, type = ?, angle = ?,
        volume = ?, pain = ?, coverage = ?, covered_by = COALESCE(?, covered_by)
      WHERE id = ? AND user_id = ?`,
    [
      clean.loggedOn,
      clean.platform,
      clean.source,
      clean.topic,
      clean.type,
      clean.angle,
      clean.volume,
      clean.pain,
      clean.coverage,
      covered,
      id,
      user.id,
    ],
  );
}

export async function deleteLog(user: User, id: number): Promise<void> {
  const site = await siteFor(user);
  await exec("DELETE FROM listening_log WHERE id = ? AND user_id = ? AND site_id = ?", [
    id,
    user.id,
    site.id,
  ]);
}

// ---------- content calendar ----------

type CalendarRow = {
  id: number;
  log_id: number | null;
  headline: string;
  content_type: string;
  source: string;
  gap_type: string | null;
  gap_score: number | null;
  focus_keyword: string;
  feeds_into: string;
  format: string;
  priority: string;
  sprint: string;
  publish_on: Date | string | null;
  status: string;
  angle: string;
  url: string;
  cluster_id: number | null;
};

function toItem(r: CalendarRow): CalendarItem {
  const clean = cleanCalendarInput({
    headline: r.headline,
    logId: r.log_id,
    contentType: r.content_type,
    source: r.source,
    gapType: r.gap_type,
    gapScore: r.gap_score === null ? null : Number(r.gap_score),
    focusKeyword: r.focus_keyword,
    feedsInto: r.feeds_into,
    format: r.format,
    priority: r.priority,
    sprint: r.sprint,
    publishOn: isoDay(r.publish_on),
    status: r.status,
    angle: r.angle,
    url: r.url,
    clusterId: r.cluster_id === null ? null : Number(r.cluster_id),
  })!;
  return { ...clean, id: Number(r.id) };
}

export async function listCalendar(user: User): Promise<CalendarItem[]> {
  const site = await siteFor(user);
  const list = await rows<CalendarRow>(
    `SELECT * FROM calendar_items WHERE site_id = ? AND user_id = ?
      ORDER BY publish_on IS NULL, publish_on, id LIMIT ${MAX_CALENDAR}`,
    [site.id, user.id],
  );
  return list.map(toItem);
}

function calendarValues(c: NonNullable<ReturnType<typeof cleanCalendarInput>>) {
  return [
    c.headline,
    c.contentType,
    c.source,
    c.gapType,
    c.gapScore,
    c.focusKeyword,
    c.feedsInto,
    c.format,
    c.priority,
    c.sprint,
    c.publishOn,
    c.status,
    c.angle,
    c.url,
    c.clusterId,
  ];
}

/** A cluster tag only sticks when the cluster belongs to this site. */
async function checkCluster(siteId: number, clusterId: number | null): Promise<number | null> {
  if (!clusterId) return null;
  const c = await first<{ id: number }>("SELECT id FROM clusters WHERE id = ? AND site_id = ?", [
    clusterId,
    siteId,
  ]);
  return c ? Number(c.id) : null;
}

export async function addCalendar(user: User, input: unknown): Promise<number> {
  const site = await siteFor(user);
  const clean = cleanCalendarInput(input);
  if (!clean) throw new GapError("Enter a working headline.");
  if (clean.logId) {
    const log = await first<LogRow>(
      "SELECT *, NULL AS calendar_id FROM listening_log WHERE id = ? AND user_id = ? AND site_id = ?",
      [clean.logId, user.id, site.id],
    );
    if (!log) clean.logId = null;
    else {
      // SOP-002 step 13: the gap's score and angle travel with it.
      const entry = toLog(log);
      clean.gapScore = gapScore(entry);
      if (!clean.angle) clean.angle = entry.angle;
    }
  }
  const count = await first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM calendar_items WHERE site_id = ?",
    [site.id],
  );
  clean.clusterId = await checkCluster(Number(site.id), clean.clusterId);
  if (Number(count?.n ?? 0) >= MAX_CALENDAR)
    throw new GapError(`The calendar holds ${MAX_CALENDAR} items per site.`);
  const result = await exec(
    `INSERT INTO calendar_items (user_id, site_id, log_id, headline, content_type, source, gap_type, gap_score,
        focus_keyword, feeds_into, format, priority, sprint, publish_on, status, angle, url, cluster_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [user.id, site.id, clean.logId, ...calendarValues(clean)],
  );
  return Number(result.insertId);
}

export async function updateCalendar(user: User, id: number, input: unknown): Promise<void> {
  const site = await siteFor(user);
  const clean = cleanCalendarInput(input);
  if (!clean) throw new GapError("Enter a working headline.");
  clean.clusterId = await checkCluster(Number(site.id), clean.clusterId);
  const result = await exec(
    `UPDATE calendar_items SET headline = ?, content_type = ?, source = ?, gap_type = ?, gap_score = ?,
        focus_keyword = ?, feeds_into = ?, format = ?, priority = ?, sprint = ?, publish_on = ?, status = ?,
        angle = ?, url = ?, cluster_id = ?
      WHERE id = ? AND user_id = ? AND site_id = ?`,
    [...calendarValues(clean), id, user.id, site.id],
  );
  if (result.affectedRows === 0) throw new GapError("That calendar item was not found.");
}

export async function deleteCalendar(user: User, id: number): Promise<void> {
  const site = await siteFor(user);
  await exec("DELETE FROM calendar_items WHERE id = ? AND user_id = ? AND site_id = ?", [
    id,
    user.id,
    site.id,
  ]);
}

export async function refreshInventory(user: User, fetcher = fetchPublicPage): Promise<Inventory> {
  const site = await siteFor(user);
  const row = await first<{ fetched_at: Date | string }>(
    "SELECT fetched_at FROM site_inventory WHERE site_id = ?",
    [site.id],
  );
  if (row && Date.now() - new Date(row.fetched_at).getTime() < 3600 * 1000) {
    throw new GapError("The sitemap was read in the last hour. Try again later.");
  }
  return inventoryFor(site, true, fetcher);
}

export async function inventoryState(user: User): Promise<Inventory> {
  const site = await siteFor(user);
  const row = await first<{ pages: string; note: string; fetched_at: Date | string }>(
    "SELECT pages, note, fetched_at FROM site_inventory WHERE site_id = ?",
    [site.id],
  );
  if (!row) return { pages: [], fetchedAt: null, note: "" };
  return {
    pages: [],
    fetchedAt: new Date(row.fetched_at).toISOString(),
    note: row.note,
  };
}

// ---------- monthly review (SOP-002 step 14) ----------

export type PageResult = {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  /** How the piece does for its own focus keyword, from the saved weekly history (last 4 weeks). */
  keyword?: { clicks: number; impressions: number; position: number } | null;
};

function pageKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return url;
  }
}

/** Last 28 settled days from Search Console for every published calendar item. */
export async function publishedResults(
  user: User,
  fetcher: typeof fetch = fetch,
): Promise<{ startDate: string; endDate: string; results: Record<number, PageResult | null> }> {
  const site = await siteFor(user);
  const sc = await import("./search-console.server");
  const live = await sc.liveSite(user.id, site.id);
  if (!live?.gsc_property)
    throw new GapError("Connect Search Console for this site to see results.");
  const items = (await listCalendar(user)).filter((i) => i.status === "Published" && i.url);
  const startDate = sc.day(sc.LAG_DAYS + 27);
  const endDate = sc.day(sc.LAG_DAYS);
  const results: Record<number, PageResult | null> = {};
  if (!items.length) return { startDate, endDate, results };
  const data = await sc.gsc(
    user.id,
    `/sites/${encodeURIComponent(live.gsc_property)}/searchAnalytics/query`,
    { startDate, endDate, dimensions: ["page"], type: "web", rowLimit: 25000 },
    fetcher,
  );
  const byPage = new Map<string, PageResult>();
  for (const r of (data["rows"] ?? []) as Array<{
    keys?: string[];
    clicks?: number;
    impressions?: number;
    ctr?: number;
    position?: number;
  }>) {
    const key = pageKey(r.keys?.[0] ?? "");
    byPage.set(key, {
      clicks: Number(r.clicks ?? 0),
      impressions: Number(r.impressions ?? 0),
      ctr: Number(r.ctr ?? 0),
      position: Number(r.position ?? 0),
    });
  }
  // The focus keyword's own result, so "published" is judged by the search it was written for.
  const { lastWeeks, totalsOver } = await import("./page-data.server");
  const weeks = await lastWeeks(Number(site.id), 4).catch(() => [] as string[]);
  const queries = weeks.length
    ? await totalsOver(Number(site.id), "query", weeks).catch(() => new Map())
    : new Map();
  for (const i of items) {
    const page = byPage.get(pageKey(i.url)) ?? null;
    const q = i.focusKeyword ? queries.get(i.focusKeyword.toLowerCase()) : undefined;
    const keyword = q
      ? { clicks: q.clicks, impressions: q.impressions, position: q.position }
      : null;
    results[i.id] = page
      ? { ...page, keyword }
      : keyword
        ? { clicks: 0, impressions: 0, ctr: 0, position: 0, keyword }
        : null;
  }
  return { startDate, endDate, results };
}
