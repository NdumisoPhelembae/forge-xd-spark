// Google updates for the Progress tab: Google's ranking update list, read from
// its Search Status Dashboard feed every 6 hours, and each site's before and
// after for every update in the last 16 months (Search Console, plus AI
// assistant visits from Google Analytics when connected). Results are stored
// per site; early reads are redone daily until the full 56 days are in, then
// kept. Server only. Logic: src/lib/google-updates.ts.
import { exec, first, rows } from "./db.server";
import { planFor, type PlanId } from "../plans";
import {
  computeImpact,
  FEED_URL,
  parseFeed,
  updateWindows,
  type AiVisits,
  type GoogleUpdate,
  type Metrics,
  type Row,
  type UpdateImpact,
  type UpdateWindows,
} from "../google-updates";
import { brandFromUrl, parseBrandTerms } from "../visibility-gap";
import { day, gsc, LAG_DAYS, liveSite } from "./search-console.server";

const FEED_HOURS = 6;
const HISTORY_DAYS = 480;
const ROWS = 25000;

/** Reads Google's update list when the stored copy is older than 6 hours. */
export async function refreshFeed(f: typeof fetch = fetch, force = false): Promise<number> {
  if (!force) {
    const last = await first<{ at: Date | string | null }>(
      "SELECT MAX(fetched_at) AS at FROM google_updates",
    );
    if (last?.at && Date.now() - new Date(last.at).getTime() < FEED_HOURS * 3_600_000) return 0;
  }
  const response = await f(FEED_URL, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`Google update feed answered ${response.status}`);
  const updates = parseFeed(await response.json());
  for (const u of updates)
    await exec(
      `INSERT INTO google_updates (id, title, kind, begin_on, end_on, fetched_at)
       VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE title = VALUES(title), kind = VALUES(kind), begin_on = VALUES(begin_on),
         end_on = VALUES(end_on), fetched_at = VALUES(fetched_at)`,
      [u.id, u.title, u.kind, u.begin, u.end],
    );
  return updates.length;
}

const iso = (v: Date | string | null) =>
  v === null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);

/** Updates in the last 16 months (as far back as Search Console keeps data), newest first. */
export async function recentUpdates(): Promise<GoogleUpdate[]> {
  const list = await rows<{
    id: string;
    title: string;
    kind: string;
    begin_on: Date | string;
    end_on: Date | string | null;
  }>(
    `SELECT id, title, kind, begin_on, end_on FROM google_updates
      WHERE begin_on >= UTC_DATE() - INTERVAL ${HISTORY_DAYS - 60} DAY ORDER BY begin_on DESC LIMIT 40`,
  );
  return list.map((u) => ({
    id: u.id,
    title: u.title,
    kind: (["core", "spam", "reviews", "helpful"].includes(u.kind)
      ? u.kind
      : "other") as GoogleUpdate["kind"],
    begin: iso(u.begin_on)!,
    end: iso(u.end_on),
  }));
}

async function totals(
  userId: number,
  property: string,
  range: { start: string; end: string },
  f: typeof fetch,
): Promise<Metrics> {
  const r = await gsc(
    userId,
    `/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
    { startDate: range.start, endDate: range.end, type: "web" },
    f,
  );
  const row = ((r["rows"] ?? []) as Array<Partial<Metrics>>)[0] ?? {};
  return {
    clicks: Math.round(row.clicks ?? 0),
    impressions: Math.round(row.impressions ?? 0),
    ctr: Number(row.ctr ?? 0),
    position: Number(row.position ?? 0),
  };
}

async function byDimension(
  userId: number,
  property: string,
  dimension: "page" | "query",
  range: { start: string; end: string },
  f: typeof fetch,
): Promise<Row[]> {
  const r = await gsc(
    userId,
    `/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
    {
      startDate: range.start,
      endDate: range.end,
      type: "web",
      dimensions: [dimension],
      rowLimit: ROWS,
    },
    f,
  );
  return (
    (r["rows"] ?? []) as Array<{
      keys?: string[];
      clicks?: number;
      impressions?: number;
      position?: number;
    }>
  )
    .filter((x) => x.keys?.[0])
    .map((x) => ({
      key: String(x.keys![0]).slice(0, 2048),
      clicks: Math.round(x.clicks ?? 0),
      impressions: Math.round(x.impressions ?? 0),
      position: Number(x.position ?? 0),
    }));
}

type Site = {
  id: number;
  user_id: number;
  url: string;
  gsc_property: string;
  ga4_property: string | null;
};

async function aiFor(
  site: Site,
  windows: UpdateWindows,
  f: typeof fetch,
): Promise<AiVisits | null> {
  if (!site.ga4_property) return null;
  const owner = await first<{ email: string; plan: string }>(
    "SELECT email, plan FROM users WHERE id = ?",
    [site.user_id],
  );
  if (!owner) return null;
  const analytics = await import("./analytics.server");
  if (!analytics.analyticsOpen(owner.email, planFor(owner.plan).id)) return null;
  if (!(await analytics.analyticsConnected(Number(site.user_id)))) return null;
  try {
    const [before, after] = await analytics.aiVisitsBetween(
      Number(site.user_id),
      site.ga4_property,
      [windows.before, windows.after],
      f,
    );
    const names = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
    const byAssistant = [...names]
      .map((name) => ({ name, before: before?.[name] ?? 0, after: after?.[name] ?? 0 }))
      .sort((a, b) => b.after + b.before - (a.after + a.before));
    const sum = (o: Record<string, number> | undefined) =>
      Object.values(o ?? {}).reduce((s, v) => s + v, 0);
    return { before: sum(before), after: sum(after), byAssistant };
  } catch (error) {
    console.error(`AI visits for update on site ${site.id} failed:`, error);
    return null;
  }
}

async function brandTermsFor(site: Site): Promise<string[]> {
  const { latestGapReport } = await import("./reports.server");
  const report = await latestGapReport(Number(site.user_id), Number(site.id)).catch(() => null);
  return report && report.site.id === Number(site.id)
    ? report.settings.brandTerms
    : parseBrandTerms(brandFromUrl(site.url));
}

/** Measures one update for one site and stores it. Null while fewer than 7 days have settled. */
export async function measureUpdate(
  site: Site,
  update: GoogleUpdate,
  f: typeof fetch = fetch,
): Promise<UpdateImpact | null> {
  const windows = updateWindows(update.begin, day(LAG_DAYS));
  if (!windows) return null;
  const uid = Number(site.user_id);
  const p = site.gsc_property;
  const [before, after, pagesBefore, pagesAfter, queriesBefore, queriesAfter] = await Promise.all([
    totals(uid, p, windows.before, f),
    totals(uid, p, windows.after, f),
    byDimension(uid, p, "page", windows.before, f),
    byDimension(uid, p, "page", windows.after, f),
    byDimension(uid, p, "query", windows.before, f),
    byDimension(uid, p, "query", windows.after, f),
  ]);
  const impact = computeImpact({
    windows,
    before,
    after,
    pagesBefore,
    pagesAfter,
    queriesBefore,
    queriesAfter,
    brandTerms: await brandTermsFor(site),
    ai: await aiFor(site, windows, f),
  });
  await exec(
    `INSERT INTO update_impacts (site_id, update_id, data, final, computed_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE data = VALUES(data), final = VALUES(final), computed_at = VALUES(computed_at)`,
    [site.id, update.id, JSON.stringify(impact), windows.final ? 1 : 0],
  );
  return impact;
}

export type StoredImpact = { impact: UpdateImpact; computedAt: string };

export async function impactsFor(siteId: number): Promise<Record<string, StoredImpact>> {
  const list = await rows<{ update_id: string; data: string; computed_at: Date | string }>(
    "SELECT update_id, data, computed_at FROM update_impacts WHERE site_id = ?",
    [siteId],
  );
  const out: Record<string, StoredImpact> = {};
  for (const r of list) {
    try {
      out[r.update_id] = {
        impact: JSON.parse(r.data) as UpdateImpact,
        computedAt: new Date(r.computed_at).toISOString(),
      };
    } catch {
      // Skip a broken row; it is measured again.
    }
  }
  return out;
}

/**
 * Measures the updates a site still needs: never measured, or an early read
 * older than a day. A few at a time, newest first.
 */
export async function fillSite(
  siteId: number,
  limit = 3,
  f: typeof fetch = fetch,
): Promise<number> {
  const site = await first<Site>(
    "SELECT id, user_id, url, gsc_property, ga4_property FROM sites WHERE id = ? AND gsc_property IS NOT NULL",
    [siteId],
  );
  if (!site) return 0;
  const done = await rows<{ update_id: string; final: number; computed_at: Date | string }>(
    "SELECT update_id, final, computed_at FROM update_impacts WHERE site_id = ?",
    [siteId],
  );
  const state = new Map(done.map((d) => [d.update_id, d]));
  let measured = 0;
  for (const u of await recentUpdates()) {
    if (measured >= limit) break;
    const s = state.get(u.id);
    if (s && (Number(s.final) || Date.now() - new Date(s.computed_at).getTime() < 24 * 3_600_000))
      continue;
    if (!updateWindows(u.begin, day(LAG_DAYS))) continue;
    await measureUpdate(site, u, f);
    measured += 1;
  }
  return measured;
}

/** Hourly: the feed, then a few sites with updates to measure. Starter and above. */
export async function refreshDueUpdates(batch = 5, f: typeof fetch = fetch): Promise<void> {
  await refreshFeed(f).catch((error) => console.error("Google update feed failed:", error));
  const sites = await rows<{ id: number; plan: string }>(
    `SELECT s.id, u.plan FROM sites s JOIN users u ON u.id = s.user_id
      JOIN google_connections g ON g.user_id = s.user_id
      WHERE s.gsc_property IS NOT NULL ORDER BY s.id`,
  );
  let budget = batch;
  for (const s of sites) {
    if (budget <= 0) break;
    if (!planFor(s.plan).limits.cannibalisation) continue;
    budget -= await fillSite(Number(s.id), 2, f).catch(() => 1);
  }
}

export type UpdatesView = {
  updates: Array<GoogleUpdate & { impact: StoredImpact | null; daysToFinal: number }>;
  lastSettled: string;
};

/** Updates with this site's results, and a background fill of anything missing. */
export async function updatesFor(user: { id: number; plan: PlanId }): Promise<UpdatesView | null> {
  const site = await liveSite(user.id);
  if (!site?.gsc_property) return null;
  if ((await recentUpdates()).length === 0)
    await refreshFeed(fetch, true).catch((error) =>
      console.error("Google update feed failed:", error),
    );
  const updates = await recentUpdates();
  const impacts = await impactsFor(Number(site.id));
  const lastSettled = day(LAG_DAYS);
  const { daysToFinal } = await import("../google-updates");
  // Fill gaps in the background, so the tab opens straight away.
  const missing = updates.some(
    (u) => updateWindows(u.begin, lastSettled) && !impacts[u.id]?.impact.windows.final,
  );
  if (missing) void fillSite(Number(site.id), 4).catch(() => undefined);
  return {
    lastSettled,
    updates: updates.map((u) => ({
      ...u,
      impact: impacts[u.id] ?? null,
      daysToFinal: daysToFinal(u.begin, lastSettled),
    })),
  };
}
