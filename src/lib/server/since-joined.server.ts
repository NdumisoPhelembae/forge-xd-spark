// "Your progress since you joined" (Ndumiso, 8 December 2026): the positive
// signals a site gained since it was added to ForgeXD, not clicks alone.
// Each measure compares the same length of time before and now, from data the
// tool already keeps, so nothing extra is fetched or paid for:
//   clicks, impressions  the 28 days before the site was added, and the latest 28
//   page one searches    the last full week before joining, and the latest week
//   AI answers           the first week of tracking, and the latest week
//   AI visits            the first Analytics read, and the latest
//   search features      the first Google results check per keyword, and the latest
// The wording is "since you joined", never "because of ForgeXD". Server only.
import { first, rows } from "./db.server";

import type { Measure, SinceJoined } from "../since-joined";
export type { Measure, MeasureKey, SinceJoined } from "../since-joined";

const day = (v: Date | string) =>
  v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

async function searchTotals(siteId: number, joinedOn: string): Promise<Measure[]> {
  const span = await first<{ lo: Date | string | null; hi: Date | string | null }>(
    "SELECT MIN(day) AS lo, MAX(day) AS hi FROM gsc_daily WHERE site_id = ?",
    [siteId],
  );
  if (!span?.lo || !span.hi) return [];
  const hi = day(span.hi);
  const nowFrom = addDays(hi, -27);
  if (nowFrom < joinedOn) return [];
  const sum = (from: string, to: string) =>
    first<{ n: number; clicks: number; impressions: number }>(
      `SELECT COUNT(*) AS n, COALESCE(SUM(clicks), 0) AS clicks, COALESCE(SUM(impressions), 0) AS impressions
         FROM gsc_daily WHERE site_id = ? AND day BETWEEN ? AND ?`,
      [siteId, from, to],
    );
  const before = await sum(addDays(joinedOn, -28), addDays(joinedOn, -1));
  const now = await sum(nowFrom, hi);
  // A before window with gaps would flatter the change: it needs most of its days.
  if (!before || Number(before.n) < 21 || !now) return [];
  return [
    { key: "clicks", before: Number(before.clicks), now: Number(now.clicks) },
    { key: "impressions", before: Number(before.impressions), now: Number(now.impressions) },
  ];
}

/** Bing clicks: the 28 days before joining against the latest 28, once Bing is connected. */
async function bingTotals(siteId: number, joinedOn: string): Promise<Measure | null> {
  const span = await first<{ hi: Date | string | null }>(
    "SELECT MAX(day) AS hi FROM bing_daily WHERE site_id = ?",
    [siteId],
  );
  if (!span?.hi) return null;
  const hi = day(span.hi);
  const nowFrom = addDays(hi, -27);
  if (nowFrom < joinedOn) return null;
  const sum = (from: string, to: string) =>
    first<{ n: number; clicks: number }>(
      "SELECT COUNT(*) AS n, COALESCE(SUM(clicks), 0) AS clicks FROM bing_daily WHERE site_id = ? AND day BETWEEN ? AND ?",
      [siteId, from, to],
    );
  const before = await sum(addDays(joinedOn, -28), addDays(joinedOn, -1));
  const now = await sum(nowFrom, hi);
  if (!before || Number(before.n) < 21 || !now) return null;
  return { key: "bing_clicks", before: Number(before.clicks), now: Number(now.clicks) };
}

/** Leads from search: the last full month before joining against the latest full month. */
async function searchLeads(siteId: number, joinedOn: string): Promise<Measure | null> {
  const { latestReportFor } = await import("./analytics.server");
  const ga = await latestReportFor(siteId);
  const ch = ga?.channels;
  if (!ch) return null;
  // Leads only count when tracking records real leads (not page views or scrolls).
  const { trackingCheck } = await import("../lead-worth");
  if (!["ok", "few_visits"].includes(trackingCheck(ga).status)) return null;
  const { SEARCH_KEYS } = await import("../channels");
  const joinMonth = joinedOn.slice(0, 7);
  const before = ch.months
    .map((m, i) => [m, i] as const)
    .filter(([m]) => m < joinMonth)
    .at(-1);
  const now = ch.months.length - 1;
  if (!before || ch.months[now]! <= joinMonth) return null;
  const leads = (i: number) =>
    ch.byChannel
      .filter((c) => SEARCH_KEYS.includes(c.key))
      .reduce((n, c) => n + c.months[i]!.leads, 0);
  return {
    key: "search_leads",
    before: leads(before[1]),
    now: leads(now),
    since: `${before[0]}-01`,
  };
}

async function pageOne(siteId: number, joinedOn: string): Promise<Measure | null> {
  const weeks = await first<{ prior: Date | string | null; latest: Date | string | null }>(
    `SELECT MAX(CASE WHEN week <= ? THEN week END) AS prior, MAX(week) AS latest
       FROM gsc_weekly_rows WHERE site_id = ? AND dim = 'query'`,
    [addDays(joinedOn, -7), siteId],
  );
  if (!weeks?.prior || !weeks.latest || day(weeks.latest) < joinedOn) return null;
  const count = async (week: string) =>
    Number(
      (
        await first<{ n: number }>(
          `SELECT COUNT(*) AS n FROM gsc_weekly_rows
            WHERE site_id = ? AND dim = 'query' AND week = ? AND item <> ''
              AND impressions > 0 AND position > 0 AND position <= 10`,
          [siteId, week],
        )
      )?.n ?? 0,
    );
  return {
    key: "page1",
    before: await count(day(weeks.prior)),
    now: await count(day(weeks.latest)),
  };
}

async function aiCited(siteId: number): Promise<Measure | null> {
  const weeks = await first<{ lo: Date | string | null; hi: Date | string | null }>(
    "SELECT MIN(week) AS lo, MAX(week) AS hi FROM ai_answers WHERE site_id = ?",
    [siteId],
  );
  if (!weeks?.lo || !weeks.hi || day(weeks.lo) === day(weeks.hi)) return null;
  const at = (week: string) =>
    first<{ asked: number; cited: number }>(
      `SELECT COUNT(DISTINCT question_id) AS asked,
              COUNT(DISTINCT CASE WHEN cited = 1 THEN question_id END) AS cited
         FROM ai_answers WHERE site_id = ? AND week = ?`,
      [siteId, week],
    );
  const [b, n] = await Promise.all([at(day(weeks.lo)), at(day(weeks.hi))]);
  if (!b || !n) return null;
  return {
    key: "ai_cited",
    before: Number(b.cited),
    beforeOf: Number(b.asked),
    now: Number(n.cited),
    of: Number(n.asked),
    since: day(weeks.lo),
  };
}

async function aiVisits(siteId: number): Promise<Measure | null> {
  const list = await rows<{ end_on: Date | string; data: string | Record<string, unknown> }>(
    `(SELECT end_on, data FROM ga4_reports WHERE site_id = ? ORDER BY fetched_at ASC LIMIT 1)
     UNION ALL
     (SELECT end_on, data FROM ga4_reports WHERE site_id = ? ORDER BY fetched_at DESC LIMIT 1)`,
    [siteId, siteId],
  ).catch(() => []);
  if (list.length < 2) return null;
  const [a, b] = list as [(typeof list)[0], (typeof list)[0]];
  // Each read covers 28 days: the two must not overlap.
  if (day(b.end_on) < addDays(day(a.end_on), 28)) return null;
  const sessions = (r: (typeof list)[0]) => {
    const d = (typeof r.data === "string" ? JSON.parse(r.data) : r.data) as {
      ai?: { sessions?: number };
    };
    return Number(d.ai?.sessions ?? NaN);
  };
  const before = sessions(a);
  const now = sessions(b);
  if (!Number.isFinite(before) || !Number.isFinite(now)) return null;
  return { key: "ai_visits", before, now, since: day(a.end_on) };
}

async function searchFeatures(siteId: number, userId: number): Promise<Measure | null> {
  const { latestGapReport } = await import("./reports.server");
  const report = await latestGapReport(userId, siteId).catch(() => null);
  if (!report) return null;
  const gap = await import("./gap-cpc.server");
  const location = await gap.cpcLocation(siteId);
  if (location === null) return null;
  const keywords = gap.topKeywords(report, 20);
  if (!keywords.length) return null;
  const device = await gap.deviceFor(siteId);
  type Features = { snippet: string | null; aiCited?: string[] };
  const list = await rows<{
    keyword: string;
    features: string | Features;
    fetched_at: Date | string;
  }>(
    `SELECT keyword, features, fetched_at FROM dfs_serp
      WHERE location = ? AND device = ? AND features IS NOT NULL
        AND keyword IN (${keywords.map(() => "?").join(",")})
      ORDER BY fetched_at ASC`,
    [location, device, ...keywords],
  );
  const { matches } = await import("../serp-features");
  const held = (raw: string | Features) => {
    try {
      const f = (typeof raw === "string" ? JSON.parse(raw) : raw) as Features;
      return Boolean(
        (f.snippet && matches(f.snippet, report.site.url)) ||
        f.aiCited?.some((d) => matches(d, report.site.url)),
      );
    } catch {
      return false;
    }
  };
  const firstOf = new Map<string, (typeof list)[0]>();
  const lastOf = new Map<string, (typeof list)[0]>();
  for (const r of list) {
    const k = r.keyword.toLowerCase();
    if (!firstOf.has(k)) firstOf.set(k, r);
    lastOf.set(k, r);
  }
  // Only keywords checked at least twice, a week or more apart.
  const compared = [...firstOf.keys()].filter(
    (k) =>
      Date.parse(String(lastOf.get(k)!.fetched_at)) -
        Date.parse(String(firstOf.get(k)!.fetched_at)) >=
      7 * 86_400_000,
  );
  if (!compared.length) return null;
  const since = compared
    .map((k) => day(firstOf.get(k)!.fetched_at))
    .sort()
    .at(0);
  return {
    key: "features",
    before: compared.filter((k) => held(firstOf.get(k)!.features)).length,
    now: compared.filter((k) => held(lastOf.get(k)!.features)).length,
    of: compared.length,
    beforeOf: compared.length,
    ...(since ? { since } : {}),
  };
}

export async function sinceJoined(siteId: number, userId: number): Promise<SinceJoined | null> {
  const site = await first<{ created_at: Date | string }>(
    "SELECT created_at FROM sites WHERE id = ?",
    [siteId],
  );
  if (!site) return null;
  const joinedOn = day(site.created_at);
  const settle = <T>(p: Promise<T>) => p.catch(() => null);
  const [totals, bing, leads, page1, cited, visits, features] = await Promise.all([
    settle(searchTotals(siteId, joinedOn)),
    settle(bingTotals(siteId, joinedOn)),
    settle(searchLeads(siteId, joinedOn)),
    settle(pageOne(siteId, joinedOn)),
    settle(aiCited(siteId)),
    settle(aiVisits(siteId)),
    settle(searchFeatures(siteId, userId)),
  ]);
  const measures = [...(totals ?? []), bing, leads, page1, cited, visits, features].filter(
    (m): m is Measure => Boolean(m),
  );
  return {
    joinedOn,
    // Search Console data arrives about 3 days late.
    firstCheckOn: totals?.length ? null : addDays(joinedOn, 31),
    measures,
  };
}
