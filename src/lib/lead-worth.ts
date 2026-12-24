// What leads are worth, for the Experimental money estimates (9 December 2026):
// whether Analytics records leads at all (the tracking check), what one lead is
// worth, a careful low to high range for missed leads, and whether a CTR test
// changed the leads its page brings, judged against the rest of the site.
// Everything here would rather say "not enough data" than show a number that
// could mislead. Pure functions, safe on the client and the server.
import { MIN_SITE_SESSIONS, SUSPECT_RATE } from "./missed-leads";
import { SEARCH_KEYS, type ChannelReport } from "./channels";

// ── Tracking check ─────────────────────────────────────────────────────────

export type Tracking =
  /** Key events look like real leads (and revenue, when the site sells online). */
  | { status: "ok"; names: string[]; revenue: boolean; searchLeads: number }
  /** No key events, but purchases with revenue are recorded. */
  | { status: "revenue_only" }
  /** Nothing that counts as a lead or a sale. */
  | { status: "no_key_events" }
  /**
   * Key events fire on most visits, so they cannot tell a lead from a visit.
   * `ordinary` lists key events named like visit events (page_view, scroll...);
   * when it is empty, one of the lead named events fires too often.
   */
  | {
      status: "suspect";
      rate: number;
      names: string[];
      ordinary: string[];
      recentRate: number | null;
    }
  /**
   * The last 7 days look right, so the key events were cleaned up; the 28 day
   * figures still include the days before it and clear by `clearsOn`.
   */
  | { status: "settling"; rate: number; recentRate: number; clearsOn: string; names: string[] }
  /** Leads are recorded, but too few visits from search to judge a rate. */
  | { status: "few_visits"; sessions: number; names: string[] };

export type TrackingInput = {
  propertyKeyEvents: number;
  keyEventNames?: string[] | undefined;
  /** The 28 day window's last day (yyyy-mm-dd). */
  end?: string | undefined;
  organic: {
    sessions: number;
    keySessions?: number | undefined;
    recent?: { start: string; sessions: number; keySessions: number } | undefined;
  };
  channels?: ChannelReport | undefined;
};

/** Visits from search needed in the last 7 days to trust their rate. */
export const RECENT_MIN_SESSIONS = 30;

/** Events Analytics records on ordinary visits: never a lead. */
const ORDINARY_EVENTS =
  /^(page_view|scroll|session_start|first_visit|user_engagement|click|file_download|video_start|video_progress|view_search_results|form_start)$/i;

export function trackingCheck(report: TrackingInput): Tracking {
  const names = report.keyEventNames ?? [];
  const revenue = Boolean(report.channels?.byChannel.some((c) => c.total.revenue > 0));
  if (report.propertyKeyEvents <= 0)
    return revenue ? { status: "revenue_only" } : { status: "no_key_events" };
  const sessions = report.organic.sessions;
  const keySessions = report.organic.keySessions ?? 0;
  if (sessions >= MIN_SITE_SESSIONS && keySessions / sessions > SUSPECT_RATE) {
    const recent = report.organic.recent;
    const recentRate =
      recent && recent.sessions >= RECENT_MIN_SESSIONS
        ? recent.keySessions / recent.sessions
        : null;
    if (recentRate !== null && recentRate <= SUSPECT_RATE && recent) {
      // The window clears 28 days after the first clean day.
      const clearsOn = new Date(Date.parse(`${recent.start}T00:00:00Z`) + 28 * 86_400_000)
        .toISOString()
        .slice(0, 10);
      return { status: "settling", rate: keySessions / sessions, recentRate, clearsOn, names };
    }
    return {
      status: "suspect",
      rate: keySessions / sessions,
      names,
      ordinary: names.filter((n) => ORDINARY_EVENTS.test(n)),
      recentRate,
    };
  }
  if (sessions < MIN_SITE_SESSIONS) return { status: "few_visits", sessions, names };
  return { status: "ok", names, revenue, searchLeads: keySessions };
}

// ── What one lead is worth ─────────────────────────────────────────────────

export type LeadValue = {
  value: number;
  /** "revenue": measured revenue per lead from search; "entered": the owner's own figure. */
  basis: "revenue" | "entered";
};

/** The 3 most recent full months a value per lead is measured over. */
export const VALUE_MONTHS = 3;
/** Leads from search over those months needed before revenue per lead is trusted. */
export const MIN_VALUE_LEADS = 10;

/**
 * Revenue per lead from search when the site records revenue and has enough
 * leads to divide by (the same source Sales by channel uses); otherwise the
 * lead value the owner entered; otherwise null, and no money is shown.
 */
export function valuePerLead(
  channels: ChannelReport | null | undefined,
  entered: number | null | undefined,
): LeadValue | null {
  if (channels) {
    const from = Math.max(0, channels.months.length - VALUE_MONTHS);
    let leads = 0;
    let revenue = 0;
    for (const c of channels.byChannel) {
      if (!SEARCH_KEYS.includes(c.key)) continue;
      for (const m of c.months.slice(from)) {
        leads += m.leads;
        revenue += m.revenue;
      }
    }
    if (revenue > 0 && leads >= MIN_VALUE_LEADS)
      return { value: revenue / leads, basis: "revenue" };
  }
  return entered && entered > 0 ? { value: entered, basis: "entered" } : null;
}

// ── A careful range ───────────────────────────────────────────────────────

/**
 * The range a conversion rate plausibly sits in, given how many visits it was
 * measured on (Wilson score interval, 90%). Few visits give a wide range.
 */
export function rateRange(keySessions: number, sessions: number, z = 1.645): [number, number] {
  if (sessions <= 0) return [0, 0];
  const p = Math.min(1, keySessions / sessions);
  const z2 = z * z;
  const centre = (p + z2 / (2 * sessions)) / (1 + z2 / sessions);
  const half =
    (z * Math.sqrt((p * (1 - p)) / sessions + z2 / (4 * sessions * sessions))) /
    (1 + z2 / sessions);
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

export type Worth = {
  leadsLow: number;
  leadsHigh: number;
  /** Money a month; null when no value per lead is known. */
  low: number | null;
  high: number | null;
  basis: LeadValue["basis"] | null;
  valuePerLead: number | null;
};

/**
 * Missed leads a month as a low to high range: the point estimate scaled by how
 * far the site's search conversion rate could plausibly be from what was
 * measured, then priced with the value per lead. Both ends are rounded down.
 */
export function worthRange(
  leadsPerMonth: number,
  site: { sessions: number; keySessions: number },
  value: LeadValue | null,
): Worth | null {
  if (leadsPerMonth <= 0 || site.sessions <= 0 || site.keySessions <= 0) return null;
  const rate = site.keySessions / site.sessions;
  const [lo, hi] = rateRange(site.keySessions, site.sessions);
  const leadsLow = Math.floor(((leadsPerMonth * lo) / rate) * 10) / 10;
  const leadsHigh = Math.floor(((leadsPerMonth * hi) / rate) * 10) / 10;
  const price = (n: number) => (value ? Math.floor(n * value.value) : null);
  return {
    leadsLow,
    leadsHigh,
    low: price(leadsLow),
    high: price(leadsHigh),
    basis: value?.basis ?? null,
    valuePerLead: value?.value ?? null,
  };
}

// ── Did a CTR test change leads? ──────────────────────────────────────────

/** Leads before and after on the tested page and across the whole site (search visits). */
export type LeadCounts = {
  pageBefore: number;
  pageAfter: number;
  siteBefore: number;
  siteAfter: number;
};

export type LeadChange =
  | { verdict: "few_leads"; pageBefore: number; pageAfter: number }
  | {
      verdict: "up" | "down" | "no_clear_change";
      pageBefore: number;
      pageAfter: number;
      /** Leads the page would have had after if it had moved like the rest of the site. */
      expected: number;
      /** Leads after minus expected, rounded to one decimal. */
      change: number;
    };

/** Leads on the page, before and after together, needed to judge. */
export const MIN_TEST_LEADS = 10;
/** And on the rest of the site in the 28 days before, to know how the site moved. */
export const MIN_REST_LEADS = 10;

/**
 * Compares the page's leads after the change with what it would have had if it
 * had moved like the rest of the site (so a seasonal rise is not credited to
 * the new title), and only calls a change when it is bigger than the ordinary
 * ups and downs of counts this size (about 90% confidence).
 */
export function leadChange(c: LeadCounts): LeadChange {
  const { pageBefore, pageAfter } = c;
  const restBefore = Math.max(0, c.siteBefore - pageBefore);
  const restAfter = Math.max(0, c.siteAfter - pageAfter);
  if (pageBefore + pageAfter < MIN_TEST_LEADS || restBefore < MIN_REST_LEADS)
    return { verdict: "few_leads", pageBefore, pageAfter };
  const expected = pageBefore * (restAfter / restBefore);
  const change = pageAfter - expected;
  // Both counts vary by about their square root; 1.645 of that is ordinary noise.
  const noise = 1.645 * Math.sqrt(pageAfter + Math.max(expected, 1));
  const verdict = Math.abs(change) < noise ? "no_clear_change" : change > 0 ? "up" : "down";
  return {
    verdict,
    pageBefore,
    pageAfter,
    expected: Math.round(expected * 10) / 10,
    change: Math.round(change * 10) / 10,
  };
}

/** Whole dollars, as people read them. */
export function usd(n: number): string {
  return `$${Math.round(n).toLocaleString("en-US")}`;
}
