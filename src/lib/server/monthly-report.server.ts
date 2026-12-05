// The client report (1, 3, 6 or 12 months): where the site was, what was done, what happened
// to its pages, Google updates that month and what comes next. Built from the
// saved Search Console history (gsc-archive), the Progress events, done actions
// and This week. Pro and above. Server only.
import { rows } from "./db.server";
import { liveSite } from "./search-console.server";
import type { PlanId } from "../plans";
import type { ProgressEvent } from "../progress";

// Free reads the monthly report only (Ndumiso, 4 December 2026); longer reports are paid.
const REPORT_PLANS: PlanId[] = ["free", "starter", "pro", "agency", "enterprise"];

export type MonthTotals = {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  days: number;
};

export type PageMove = { page: string; before: number; after: number };

/** Report lengths in months: monthly, quarterly, half year and a full year. */
export const SPANS = [1, 3, 6, 12] as const;
export type Span = (typeof SPANS)[number];

export type MonthlyReport = {
  available: boolean;
  /** Months covered, ending with `month`. */
  span: Span;
  /** First month of the period (YYYY-MM). */
  from: string | null;
  siteUrl: string | null;
  /** Months with saved daily data, newest first (YYYY-MM). */
  months: string[];
  month: string | null;
  now: MonthTotals | null;
  previous: MonthTotals | null;
  lastYear: MonthTotals | null;
  did: ProgressEvent[];
  gained: PageMove[];
  lost: PageMove[];
  updates: Array<{ title: string; begin: string; sentence: string | null }>;
  next: Array<{ title: string; detail: string; valueLabel: string }>;
  /** AI answers that cited the site in this period and the one before; null when none were checked. */
  ai?: {
    now: { answers: number; cited: number };
    before: { answers: number; cited: number };
  } | null; /** The AI summary, kept on shared copies so clients see it too. */
  summary?: import("../ai-layer").ReportSummary | null;
};

const ym = (d: string) => d.slice(0, 7);

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

function sum(
  days: Array<{ clicks: number; impressions: number; position: number }>,
): MonthTotals | null {
  if (!days.length) return null;
  const clicks = days.reduce((s, d) => s + d.clicks, 0);
  const impressions = days.reduce((s, d) => s + d.impressions, 0);
  const pw = days.reduce((s, d) => s + d.position * d.impressions, 0);
  return {
    clicks,
    impressions,
    ctr: impressions ? clicks / impressions : 0,
    position: impressions ? pw / impressions : 0,
    days: days.length,
  };
}

/** The Mondays saved in the archive that fall in a range of months. */
async function weeksIn(siteId: number, fromMonth: string, toMonth: string): Promise<string[]> {
  const list = await rows<{ week: Date | string }>(
    `SELECT DISTINCT week FROM gsc_weekly_rows WHERE site_id = ? AND dim = 'page'
      AND week >= ? AND week < ? ORDER BY week`,
    [siteId, `${fromMonth}-01`, `${shiftMonth(toMonth, 1)}-01`],
  );
  return list.map((r) =>
    (r.week instanceof Date ? r.week.toISOString() : String(r.week)).slice(0, 10),
  );
}

export async function monthlyReport(
  user: { id: number; plan: PlanId },
  wanted: string | null,
  wantedSpan: Span = 1,
): Promise<MonthlyReport> {
  const span: Span = user.plan === "free" ? 1 : wantedSpan;
  const site = await liveSite(user.id);
  const base: MonthlyReport = {
    available: REPORT_PLANS.includes(user.plan),
    span,
    from: null,
    siteUrl: site?.url ?? null,
    months: [],
    month: null,
    now: null,
    previous: null,
    lastYear: null,
    did: [],
    gained: [],
    lost: [],
    updates: [],
    next: [],
  };
  if (!site || !base.available) return base;
  const siteId = Number(site.id);
  const { dailyTotals } = await import("./gsc-archive.server");
  const days = await dailyTotals(siteId, "2000-01-01").catch(() => []);
  // Only whole months: the current month is still running.
  const thisMonth = new Date().toISOString().slice(0, 7);
  const months = [...new Set(days.map((d) => ym(d.date)))].filter((m) => m < thisMonth).reverse();
  base.months = months;
  const month = wanted && months.includes(wanted) ? wanted : (months[0] ?? null);
  if (!month) return base;
  base.month = month;
  const from = shiftMonth(month, -(span - 1));
  base.from = from;
  // A period: `span` months ending with `end`.
  const inPeriod = (end: string) => {
    const start = shiftMonth(end, -(span - 1));
    return days.filter((d) => ym(d.date) >= start && ym(d.date) <= end);
  };
  base.now = sum(inPeriod(month));
  // Compare only with a period that is nearly all saved: a part period overstates the change.
  const whole = (t: MonthTotals | null) =>
    t && base.now && t.days >= base.now.days * 0.9 ? t : null;
  base.previous = whole(sum(inPeriod(shiftMonth(month, -span))));
  // A year ago only means something for periods shorter than a year.
  base.lastYear = span < 12 ? whole(sum(inPeriod(shiftMonth(month, -12)))) : null;
  const inRange = (d: string) => ym(d) >= from && ym(d) <= month;

  // What we did: everything recorded that month.
  const { eventsFor } = await import("./progress.server");
  base.did = (await eventsFor(siteId).catch(() => [])).filter((e) => inRange(e.on));

  // What happened: pages that moved most against the month before.
  const { totalsOver } = await import("./page-data.server");
  const [nowWeeks, prevWeeks] = await Promise.all([
    weeksIn(siteId, from, month),
    weeksIn(siteId, shiftMonth(from, -span), shiftMonth(month, -span)),
  ]);
  if (nowWeeks.length && prevWeeks.length) {
    const [a, b] = await Promise.all([
      totalsOver(siteId, "page", nowWeeks),
      totalsOver(siteId, "page", prevWeeks),
    ]);
    // Weeks per month differ (4 or 5): compare per week.
    const per = (n: number, w: number) => Math.round((n / w) * (30.4 / 7));
    const moves: PageMove[] = [];
    for (const key of new Set([...a.keys(), ...b.keys()])) {
      const now = a.get(key);
      const was = b.get(key);
      const after = per(now?.clicks ?? 0, nowWeeks.length);
      const before = per(was?.clicks ?? 0, prevWeeks.length);
      if (Math.max(after, before) < 10) continue;
      moves.push({ page: now?.item ?? was!.item, before, after });
    }
    base.gained = moves
      .filter((m) => m.after > m.before)
      .sort((x, y) => y.after - y.before - (x.after - x.before))
      .slice(0, 5);
    base.lost = moves
      .filter((m) => m.after < m.before)
      .sort((x, y) => x.after - x.before - (y.after - y.before))
      .slice(0, 5);
  }

  // Google updates that started that month, with what they did to this site.
  const { recentUpdates, impactsFor } = await import("./google-updates.server");
  const { impactSentence } = await import("../google-updates");
  const impacts = await impactsFor(siteId).catch(() => ({}) as Record<string, never>);
  base.updates = (await recentUpdates().catch(() => []))
    .filter((u) => inRange(u.begin))
    .map((u) => {
      const i = (impacts as Record<string, { impact: import("../google-updates").UpdateImpact }>)[
        u.id
      ]?.impact;
      return { title: u.title, begin: u.begin, sentence: i ? impactSentence(i) : null };
    });

  // AI answers: answers checked in the period that cited the site, against the period before.
  const { citationsBetween } = await import("./ai-answers.server");
  const end = (m: string) => `${shiftMonth(m, 1)}-01`;
  const aiNow = await citationsBetween(siteId, `${from}-01`, end(month)).catch(() => null);
  const aiBefore = await citationsBetween(
    siteId,
    `${shiftMonth(from, -span)}-01`,
    end(shiftMonth(month, -span)),
  ).catch(() => null);
  base.ai =
    aiNow && aiNow.answers ? { now: aiNow, before: aiBefore ?? { answers: 0, cited: 0 } } : null;

  // What's next: the top of This week.
  const { thisWeek } = await import("./actions.server");
  const tw = await thisWeek(user).catch(() => null);
  base.next = (tw?.actions ?? [])
    .slice(0, 5)
    .map((a) => ({ title: a.title, detail: a.detail, valueLabel: a.valueLabel }));
  return base;
}
