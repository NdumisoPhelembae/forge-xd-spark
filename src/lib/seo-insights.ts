// At a glance numbers and opportunity lists for SEO Intelligence, studied
// from how leading SEO suites present them and rebuilt on ForgeXD's own
// methods. Pure functions shared by the server and the browser.
//
// Site Health: one 0 to 100 score from the site audit. Each failing check
// costs points by its SEO Audit SOP severity, and more when it hits more of
// the site. Fixing every page of one check gives back its whole cost.
//
// Visibility: the share of available clicks your positions earn on your
// tracked keywords, using the SOP-001 click rate by position. 100% means
// first for every keyword.
//
// Trends: two 28 day Search Console windows compared, giving quick ranking
// wins, pages losing clicks and rising searches.
import type { AuditResult, Severity } from "./site-audit";
import { isBranded } from "./visibility-gap";

// ---------- Site Health ----------

/** The most a failing check can cost, by severity. */
export const HEALTH_COST: Record<Severity, number> = { Critical: 20, High: 8, Medium: 3 };
/** Share of pages at which a check costs its full amount. */
const FULL_SPREAD = 0.2;

export type SiteHealth = {
  score: number;
  /** The checks costing the most points, biggest first. */
  costs: Array<{ title: string; severity: Severity; points: number; pages: number }>;
};

export function siteHealth(result: AuditResult): SiteHealth {
  const pages = Math.max(1, result.summary.htmlPages || result.summary.pagesCrawled);
  const costs = result.groups.map((g) => {
    const affected = new Set(g.issues.map((i) => i.url)).size;
    const spread = Math.min(1, affected / pages / FULL_SPREAD);
    // One page costs 40% of the check's points; a fifth of the site or more costs all of it.
    const points = HEALTH_COST[g.severity] * (0.4 + 0.6 * spread);
    return { title: g.title, severity: g.severity, points, pages: affected };
  });
  const lost = costs.reduce((s, c) => s + c.points, 0);
  return {
    score: Math.max(0, Math.round(100 - lost)),
    costs: costs
      .sort((a, b) => b.points - a.points)
      .map((c) => ({ ...c, points: Math.round(c.points * 10) / 10 })),
  };
}

// ---------- Visibility ----------

/**
 * Click rate by position: SOP-001 for positions 1 to 5, then a ForgeXD tail for
 * 6 to 20 (page one falls away, page two earns little). Beyond 20: nothing.
 */
const CTR_BY_POSITION = [
  0.28, 0.15, 0.11, 0.08, 0.06, 0.05, 0.04, 0.03, 0.025, 0.02, 0.01, 0.01, 0.01, 0.01, 0.01, 0.005,
  0.005, 0.005, 0.005, 0.005,
];

export function ctrAt(position: number | null): number {
  if (position === null || !Number.isFinite(position) || position < 1) return 0;
  return CTR_BY_POSITION[Math.round(position) - 1] ?? 0;
}

/** Visibility % across keywords: the clicks your positions earn against first place everywhere. */
export function visibilityPct(positions: Array<number | null>): number | null {
  if (!positions.length) return null;
  const earned = positions.reduce<number>((s, p) => s + ctrAt(p), 0);
  return Math.round((earned / (positions.length * CTR_BY_POSITION[0]!)) * 1000) / 10;
}

/** Visibility for you and each competitor from matrix rows. */
export function matrixVisibility(
  rows: Array<{ you: number | null; competitors: Array<number | null>; checkedOn: string | null }>,
  competitors: string[],
): { you: number | null; competitors: Array<{ domain: string; pct: number | null }> } | null {
  const checked = rows.filter((r) => r.checkedOn);
  if (!checked.length) return null;
  return {
    you: visibilityPct(checked.map((r) => r.you)),
    competitors: competitors.map((domain, i) => ({
      domain,
      pct: visibilityPct(checked.map((r) => r.competitors[i] ?? null)),
    })),
  };
}

// ---------- Search Console trends ----------

export type GscRow = { key: string; clicks: number; impressions: number; position: number };

export type QuickWin = {
  query: string;
  position: number;
  impressions: number;
  clicks: number;
  /** Extra clicks in 28 days if it reached position 3. */
  gain: number;
};

export type LosingPage = {
  page: string;
  clicksNow: number;
  clicksBefore: number;
  positionNow: number;
  positionBefore: number;
  impressionsNow: number;
  impressionsBefore: number;
};

export type RisingSearch = {
  query: string;
  impressionsNow: number;
  impressionsBefore: number;
  position: number;
  isNew: boolean;
};

export type Totals = { clicks: number; impressions: number; keywords: number };

export type Trends = {
  window: { start: string; end: string; previousStart: string; previousEnd: string };
  now: Totals;
  before: Totals;
  quickWins: QuickWin[];
  losingPages: LosingPage[];
  rising: RisingSearch[];
};

export const QUICK_WIN_MIN_IMPRESSIONS = 50;
const LIST_LIMIT = 50;

const byKey = (rows: GscRow[]) => new Map(rows.map((r) => [r.key, r]));

export function computeTrends(input: {
  window: Trends["window"];
  queriesNow: GscRow[];
  queriesBefore: GscRow[];
  pagesNow: GscRow[];
  pagesBefore: GscRow[];
  brandTerms: string[];
}): Trends {
  const nonBrand = (r: GscRow) => !isBranded(r.key, input.brandTerms);
  const totals = (queries: GscRow[], pages: GscRow[]): Totals => ({
    // Page totals keep the clicks Search Console hides from the query list.
    clicks: pages.reduce((s, r) => s + r.clicks, 0),
    impressions: pages.reduce((s, r) => s + r.impressions, 0),
    keywords: queries.filter((r) => r.impressions > 0).length,
  });

  const target = ctrAt(3);
  const quickWins = input.queriesNow
    .filter(
      (r) =>
        nonBrand(r) &&
        r.position >= 3.5 &&
        r.position <= 20 &&
        r.impressions >= QUICK_WIN_MIN_IMPRESSIONS,
    )
    .map((r) => ({
      query: r.key,
      position: Math.round(r.position * 10) / 10,
      impressions: r.impressions,
      clicks: r.clicks,
      gain: Math.max(0, Math.round(r.impressions * target - r.clicks)),
    }))
    .filter((r) => r.gain > 0)
    .sort((a, b) => b.gain - a.gain)
    .slice(0, LIST_LIMIT);

  const before = byKey(input.pagesBefore);
  const losingPages = input.pagesNow
    .map((now) => ({ now, then: before.get(now.key) }))
    .concat(
      input.pagesBefore
        .filter((b) => !input.pagesNow.some((n) => n.key === b.key))
        .map((then) => ({ now: { key: then.key, clicks: 0, impressions: 0, position: 0 }, then })),
    )
    .filter(
      (p): p is { now: GscRow; then: GscRow } =>
        Boolean(p.then) &&
        p.then!.clicks >= 20 &&
        p.then!.clicks - p.now.clicks >= 10 &&
        p.now.clicks <= p.then!.clicks * 0.8,
    )
    .map(({ now, then }) => ({
      page: now.key,
      clicksNow: now.clicks,
      clicksBefore: then.clicks,
      positionNow: Math.round(now.position * 10) / 10,
      positionBefore: Math.round(then.position * 10) / 10,
      impressionsNow: now.impressions,
      impressionsBefore: then.impressions,
    }))
    .sort((a, b) => b.clicksBefore - b.clicksNow - (a.clicksBefore - a.clicksNow))
    .slice(0, LIST_LIMIT);

  const queriesBefore = byKey(input.queriesBefore);
  const rising = input.queriesNow
    .filter((r) => nonBrand(r) && r.impressions >= 100)
    .map((r) => {
      const then = queriesBefore.get(r.key)?.impressions ?? 0;
      return {
        query: r.key,
        impressionsNow: r.impressions,
        impressionsBefore: then,
        position: Math.round(r.position * 10) / 10,
        isNew: then === 0,
      };
    })
    .filter((r) => r.impressionsNow >= r.impressionsBefore * 1.5)
    .sort(
      (a, b) => b.impressionsNow - b.impressionsBefore - (a.impressionsNow - a.impressionsBefore),
    )
    .slice(0, LIST_LIMIT);

  return {
    window: input.window,
    now: totals(input.queriesNow, input.pagesNow),
    before: totals(input.queriesBefore, input.pagesBefore),
    quickWins,
    losingPages,
    rising,
  };
}
