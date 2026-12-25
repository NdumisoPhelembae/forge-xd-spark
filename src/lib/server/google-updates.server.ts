// Google updates for the Progress tab: Google's ranking update list, read from
// its Search Status Dashboard feed every 6 hours, and each site's before and
// after for every update in the last 16 months (Search Console, plus AI
// assistant visits from Google Analytics when connected). Results are stored
// per site; early reads are redone daily until the full 56 days are in, then
// kept. Server only. Logic: src/lib/google-updates.ts.
import { exec, first, rows } from "./db.server";
import { planFor, type PlanId } from "../plans";
import {
  competitorMoves,
  computeImpact,
  FEED_URL,
  splitOf,
  parseFeed,
  updateWindows,
  type AiOverviewChange,
  type AiVisits,
  type CompetitorMove,
  type GoogleUpdate,
  type Metrics,
  type Row,
  type UpdateImpact,
  type UpdateWindows,
} from "../google-updates";
import { brandFromUrl, parseBrandTerms } from "../visibility-gap";
import { day, gsc, LAG_DAYS, liveSite } from "./search-console.server";
import { background } from "./db.server";
import { matches, type SerpFeatures } from "../serp-features";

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
  const feed: unknown = await response.json();
  const updates = parseFeed(feed);
  const started = new Set(updates.map((u) => u.id));
  const listed = new Set(
    (Array.isArray(feed) ? (feed as Array<Record<string, unknown>>) : []).map((x) =>
      String(x["id"] ?? "").slice(0, 60),
    ),
  );
  const saved = await rows<{ id: string; begin_on: Date | string }>(
    "SELECT id, begin_on FROM google_updates",
  );
  for (const s of saved) {
    const now = updates.find((u) => u.id === s.id);
    const announcedOnly = listed.has(s.id) && !started.has(s.id);
    // A corrected start, or an update that has only been announced: what was
    // measured against the old date is wrong, so it goes and is measured again.
    if (announcedOnly || (now && now.begin !== iso(s.begin_on)))
      await exec("DELETE FROM update_impacts WHERE update_id = ?", [s.id]);
    if (announcedOnly) await exec("DELETE FROM google_updates WHERE id = ?", [s.id]);
  }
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
  dimension: "page" | "query" | "device" | "country",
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
  const list = (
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
  return dimension === "page" ? mergeJumpLinks(list) : list;
}

/** Google reports jump links (#section) as their own pages: fold them into the page. */
export function mergeJumpLinks(list: Row[]): Row[] {
  const out = new Map<string, Row & { pw: number; w: number }>();
  for (const r of list) {
    const key = r.key.replace(/#.*$/, "");
    const t = out.get(key) ?? { key, clicks: 0, impressions: 0, position: 0, pw: 0, w: 0 };
    const w = Math.max(1, r.impressions);
    t.clicks += r.clicks;
    t.impressions += r.impressions;
    t.pw += r.position * w;
    t.w += w;
    out.set(key, t);
  }
  return [...out.values()].map(({ pw, w, ...t }) => ({ ...t, position: pw / w }));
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

function shift(range: { start: string; end: string }, days: number) {
  const move = (d: string) => {
    const x = new Date(`${d}T00:00:00Z`);
    x.setUTCDate(x.getUTCDate() + days);
    return x.toISOString().slice(0, 10);
  };
  return { start: move(range.start), end: move(range.end) };
}

/** Clicks in the same windows 52 weeks earlier: from the archive, or from Search Console while it still has them. */
async function lastYearFor(
  site: Site,
  windows: UpdateWindows,
  f: typeof fetch,
): Promise<{ before: number; after: number } | null> {
  const before = shift(windows.before, -364);
  const after = shift(windows.after, -364);
  const archive = await import("./gsc-archive.server");
  const days = await archive.dailyTotals(Number(site.id), before.start);
  const sum = (r: { start: string; end: string }) => {
    const list = days.filter((d) => d.date >= r.start && d.date <= r.end);
    return list.length === windows.days ? list.reduce((s, d) => s + d.clicks, 0) : null;
  };
  const b = sum(before);
  const a = sum(after);
  if (b !== null && a !== null) return { before: b, after: a };
  if (before.start < day(LAG_DAYS + HISTORY_DAYS)) return null;
  const [tb, ta] = await Promise.all([
    totals(Number(site.user_id), site.gsc_property, before, f),
    totals(Number(site.user_id), site.gsc_property, after, f),
  ]);
  return tb.clicks > 0 && ta.clicks > 0 ? { before: tb.clicks, after: ta.clicks } : null;
}

/** Tracked keywords in the Competitors tab: positions just before the update against the end of its after window. */
async function competitorsFor(
  site: Site,
  begin: string,
  windows: UpdateWindows,
): Promise<CompetitorMove[] | null> {
  const settings = await first<{ location: number }>(
    "SELECT location FROM matrix_settings WHERE site_id = ?",
    [site.id],
  );
  if (!settings) return null;
  const snaps = await rows<{
    keyword_id: number;
    captured_on: Date | string;
    you: number | null;
    competitors: string;
    checked: number | null;
  }>(
    `SELECT s.keyword_id, s.captured_on, s.you, s.competitors, s.checked FROM matrix_snapshots s
       JOIN matrix_keywords k ON k.id = s.keyword_id
      WHERE k.site_id = ? AND s.location = ? AND s.captured_on BETWEEN ? AND ?
      ORDER BY s.captured_on`,
    [site.id, settings.location, shift({ start: begin, end: begin }, -21).start, windows.after.end],
  );
  const byKeyword = new Map<number, typeof snaps>();
  for (const s of snaps)
    byKeyword.set(Number(s.keyword_id), [...(byKeyword.get(Number(s.keyword_id)) ?? []), s]);
  const minAfter = shift({ start: begin, end: begin }, 14).start;
  const pairs = [];
  for (const list of byKeyword.values()) {
    const day = (s: (typeof list)[number]) => iso(s.captured_on)!;
    const before = [...list].reverse().find((s) => day(s) <= begin);
    const after = [...list].reverse().find((s) => day(s) >= minAfter);
    if (!before || !after) continue;
    const parse = (s: (typeof list)[number]) => ({
      you: s.you === null ? null : Number(s.you),
      competitors: JSON.parse(s.competitors) as Array<{ domain: string; rank: number | null }>,
    });
    pairs.push({ before: parse(before), after: parse(after) });
  }
  return pairs.length ? competitorMoves(pairs) : null;
}

/** AI Overviews on tracked keywords: the last check before the update against the last in its after window. */
async function aiOverviewFor(
  site: Site,
  begin: string,
  windows: UpdateWindows,
): Promise<AiOverviewChange | null> {
  const settings = await first<{ location: number; device: string }>(
    "SELECT location, device FROM matrix_settings WHERE site_id = ?",
    [site.id],
  );
  if (!settings) return null;
  const keywords = (
    await rows<{ keyword: string }>("SELECT keyword FROM matrix_keywords WHERE site_id = ?", [
      site.id,
    ])
  ).map((k) => k.keyword);
  if (!keywords.length) return null;
  const list = await rows<{ keyword: string; features: string; fetched_at: Date | string }>(
    `SELECT keyword, features, fetched_at FROM dfs_serp
      WHERE location = ? AND device = ? AND features IS NOT NULL AND fetched_at BETWEEN ? AND ?
        AND keyword IN (${keywords.map(() => "?").join(",")})
      ORDER BY fetched_at`,
    [
      settings.location,
      settings.device,
      shift({ start: begin, end: begin }, -35).start,
      `${windows.after.end} 23:59:59`,
      ...keywords,
    ],
  );
  const host = site.url.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  let compared = 0;
  const out = { withOverviewBefore: 0, withOverviewAfter: 0, citedBefore: 0, citedAfter: 0 };
  for (const k of keywords) {
    const own = list.filter((r) => r.keyword === k);
    const before = [...own].reverse().find((r) => iso(r.fetched_at)! <= begin);
    const after = [...own].reverse().find((r) => iso(r.fetched_at)! > begin);
    if (!before || !after) continue;
    let fb: SerpFeatures;
    let fa: SerpFeatures;
    try {
      fb = (
        typeof before.features === "string" ? JSON.parse(before.features) : before.features
      ) as SerpFeatures;
      fa = (
        typeof after.features === "string" ? JSON.parse(after.features) : after.features
      ) as SerpFeatures;
    } catch {
      continue;
    }
    if (!Array.isArray(fb?.aiCited) || !Array.isArray(fa?.aiCited)) continue;
    compared += 1;
    if (fb.aiOverview) out.withOverviewBefore += 1;
    if (fa.aiOverview) out.withOverviewAfter += 1;
    if (fb.aiCited.some((d) => matches(d, host))) out.citedBefore += 1;
    if (fa.aiCited.some((d) => matches(d, host))) out.citedAfter += 1;
  }
  return compared ? { keywords: compared, ...out } : null;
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
  const [devicesBefore, devicesAfter, countriesBefore, countriesAfter] = await Promise.all([
    byDimension(uid, p, "device", windows.before, f),
    byDimension(uid, p, "device", windows.after, f),
    byDimension(uid, p, "country", windows.before, f),
    byDimension(uid, p, "country", windows.after, f),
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
    devices: splitOf(devicesBefore, devicesAfter, 3),
    countries: splitOf(countriesBefore, countriesAfter, 6),
    lastYear: await lastYearFor(site, windows, f).catch(() => null),
    competitors: await competitorsFor(site, update.begin, windows).catch(() => null),
    aiOverview: await aiOverviewFor(site, update.begin, windows).catch(() => null),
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
/** Free plans see Google updates from the last 12 months (Ndumiso, 5 December 2026). */
export const FREE_UPDATE_MONTHS = 12;

export function monthsAgo(months: number, from = new Date()): string {
  const d = new Date(from);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
}

export async function fillSite(
  siteId: number,
  limit = 3,
  f: typeof fetch = fetch,
  free = false,
): Promise<number> {
  const site = await first<Site>(
    "SELECT id, user_id, url, gsc_property, ga4_property FROM sites WHERE id = ? AND gsc_property IS NOT NULL",
    [siteId],
  );
  if (!site) return 0;
  const stored = await impactsFor(siteId);
  let measured = 0;
  const list = await recentUpdates();
  // Free plans see the last 12 months of updates.
  const candidates = free ? list.filter((u) => u.begin >= monthsAgo(FREE_UPDATE_MONTHS)) : list;
  // An update can only be measured when the site's Search Console data covers the days before it.
  const { archiveStart } = await import("./gsc-archive.server");
  const dataFrom = await archiveStart(siteId);
  if (!dataFrom) return 0;
  for (const u of candidates) {
    if (measured >= limit) break;
    const s = stored[u.id];
    // Kept: full reads with every part, and early reads from the last day.
    // Reads from before 3 December 2026 lack sections, devices and the rest, so they are redone.
    if (
      s &&
      s.impact.sections !== undefined &&
      (s.impact.windows.final || Date.now() - new Date(s.computedAt).getTime() < 24 * 3_600_000)
    )
      continue;
    const w = updateWindows(u.begin, day(LAG_DAYS));
    if (!w || w.before.start < dataFrom) continue;
    await measureUpdate(site, u, f);
    measured += 1;
  }
  return measured;
}

/** Hourly: the feed, then a few sites with updates to measure. Starter and above. */
export async function refreshDueUpdates(batch = 5, f: typeof fetch = fetch): Promise<void> {
  await refreshFeed(f).catch((error) => console.error("Google update feed failed:", error));
  const { backOff, notBackedOff } = await import("./job-backoff.server");
  const skip = notBackedOff("updates", "s.id");
  const sites = await rows<{ id: number; plan: string }>(
    `SELECT s.id, u.plan FROM sites s JOIN users u ON u.id = s.user_id
      JOIN google_connections g ON g.user_id = s.user_id
      ${skip.join}
      WHERE s.gsc_property IS NOT NULL AND ${skip.where} ORDER BY s.id`,
  );
  let budget = batch;
  for (const s of sites) {
    if (budget <= 0) break;
    budget -= await fillSite(Number(s.id), 2, f, s.plan === "free").catch(async () => {
      // A site that keeps failing waits, so later sites get their turn.
      await backOff("updates", Number(s.id));
      return 1;
    });
  }
  await sendUpdateEmails().catch((error) => console.error("Google update emails failed:", error));
}

/** Weekly digest lines: updates that started in the last week, and reads finished in it. */
export async function digestLines(siteId: number, since: string): Promise<string[]> {
  const { impactSentence } = await import("../google-updates");
  const out: string[] = [];
  const updates = await recentUpdates();
  for (const u of updates.filter((x) => x.begin >= since))
    out.push(
      `Google update: the ${u.title} started on ${u.begin}. Hold off big changes for now; the first read on how it affects you comes after 7 days.`,
    );
  const impacts = await impactsFor(siteId);
  for (const u of updates) {
    const s = impacts[u.id];
    if (!s || s.computedAt.slice(0, 10) < since) continue;
    const w = s.impact.windows;
    // Only the first early read and the full read are news.
    if (!w.final && w.days > 13) continue;
    out.push(
      `Google update, ${w.final ? "full read" : "early read"} on the ${u.title}: ${impactSentence(s.impact)}`,
    );
  }
  return out.slice(0, 3);
}

/**
 * Emails: when Google starts an update (every connected account, once), the
 * early read after a week, and the full read at 56 days. Only for updates that
 * started in the last 70 days, so measuring old updates never sends mail.
 */
export async function sendUpdateEmails(): Promise<void> {
  const { emailUser, appUrl } = await import("./mail.server");
  const { impactSentence, verdictOf } = await import("../google-updates");
  const fresh = (await recentUpdates()).filter(
    (u) => Date.parse(u.begin) >= Date.now() - 70 * 86_400_000,
  );
  if (!fresh.length) return;
  const sites = await rows<{ id: number; user_id: number; url: string }>(
    `SELECT s.id, s.user_id, s.url FROM sites s JOIN google_connections g ON g.user_id = s.user_id
      WHERE s.gsc_property IS NOT NULL`,
  );
  const host = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");
  for (const u of fresh) {
    if (Date.parse(u.begin) >= Date.now() - 4 * 86_400_000) {
      const owners = [...new Set(sites.map((x) => Number(x.user_id)))];
      for (const owner of owners)
        await emailUser(owner, "google_update", `start:${u.id}`, () => ({
          subject: `Google started the ${u.title}`,
          heading: `The ${u.title} has started`,
          paragraphs: [
            `Google began rolling out the ${u.title} on ${u.begin}. Rollouts usually take one to two weeks, and rankings can swing day to day while they run.`,
            "Hold off big changes to pages that move: a drop now may be the update, not something you did. We will email you the first read on how it affects you after 7 days, and the full read at 56 days.",
          ],
          button: { label: "Open Google updates", url: appUrl("/app#updates") },
        }));
    }
    for (const site of sites) {
      const s = (await impactsFor(Number(site.id)))[u.id];
      if (!s) continue;
      const w = s.impact.windows;
      const stage = w.final ? "full" : w.days <= 13 ? "early" : null;
      if (!stage) continue;
      const v = verdictOf(s.impact);
      await emailUser(Number(site.user_id), "google_update", `${stage}:${u.id}:${site.id}`, () => ({
        subject: `${host(site.url)} after the ${u.title}: ${v === "gained" ? "you gained clicks" : v === "lost" ? "you lost clicks" : "clicks held"}${stage === "early" ? " (early read)" : ""}`,
        heading: stage === "early" ? `Early read: ${u.title}` : `Full read: ${u.title}`,
        paragraphs: [
          `Site: ${host(site.url)}. ${w.days} days after the update started against the ${w.days} days before.`,
          impactSentence(s.impact),
          stage === "early"
            ? "This is an early read; the full read comes at 56 days. Open the tab for the pages and searches that moved."
            : "Open the tab for the pages and searches that gained and lost, and how this update fits your record.",
        ],
        button: { label: "See what moved", url: appUrl("/app#updates") },
      }));
    }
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
    (u) =>
      updateWindows(u.begin, lastSettled) &&
      (!impacts[u.id]?.impact.windows.final || impacts[u.id]?.impact.sections === undefined),
  );
  if (missing) background(() => fillSite(Number(site.id), 20, fetch, user.plan === "free"));
  return {
    lastSettled,
    updates: updates.map((u) => ({
      ...u,
      impact: impacts[u.id] ?? null,
      daysToFinal: daysToFinal(u.begin, lastSettled),
    })),
  };
}
