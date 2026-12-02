// Missed leads for the Visibility Gap: each keyword's missed clicks times the
// organic conversion rate (Google Analytics key events per visit from Google
// search) of the page that ranks for it. Pages with too few visits to judge
// use the site's organic rate. Pure functions, safe on the client and the
// server. Rules: docs/seo-tool-build-guide.md, Analytics section.
import { cleanPage } from "./ai-referrals";
import type { ScoredRow } from "./visibility-gap";

/** A page needs this many visits from Google search in 28 days for its own rate. */
export const MIN_PAGE_SESSIONS = 30;
/** And the site as a whole, for the fallback rate. */
export const MIN_SITE_SESSIONS = 30;

export type LeadPage = { page: string; sessions: number; keyEvents: number };

export type LeadSource = {
  start: string;
  end: string;
  sessions: number;
  keyEvents: number;
  pages: LeadPage[];
  /** Key events anywhere on the property, to tell "none set up" from "none from search". */
  propertyKeyEvents: number;
};

export type KeywordLeads = {
  /** Missed leads a month. */
  leads: number;
  /** Key events per visit used. */
  rate: number;
  /** Path of the page whose rate was used, or null for the site rate. */
  page: string | null;
};

export type MissedLeads =
  | { status: "no_key_events"; start: string; end: string }
  | { status: "few_visits"; start: string; end: string; sessions: number }
  | {
      status: "ok";
      start: string;
      end: string;
      /** Organic key events per visit across the site. */
      siteRate: number;
      /** Non branded missed leads a month. */
      perMonth: number;
      /** Keywords priced with their own page's rate. */
      fromPage: number;
      /** By lower case keyword, for every scored keyword with missed clicks. */
      byKeyword: Record<string, KeywordLeads>;
    };

/** A page address or path as Analytics reports it: path only, no trailing slash. */
export function pathOf(page: string): string {
  let path = page;
  try {
    path = new URL(page).pathname;
  } catch {
    // Already a path.
  }
  const clean = cleanPage(path);
  return clean.length > 1 ? clean.replace(/\/+$/, "") || "/" : clean;
}

const rateOf = (sessions: number, keyEvents: number) => Math.min(1, keyEvents / sessions);

/**
 * Prices missed clicks in leads. `landing` maps a lower case keyword to the page
 * Google shows most for it (Search Console query and page data).
 */
export function missedLeads(
  rows: ScoredRow[],
  months: number,
  source: LeadSource,
  landing: Record<string, string> = {},
): MissedLeads {
  const window = { start: source.start, end: source.end };
  if (source.propertyKeyEvents <= 0) return { status: "no_key_events", ...window };
  if (source.sessions < MIN_SITE_SESSIONS)
    return { status: "few_visits", ...window, sessions: source.sessions };
  const siteRate = rateOf(source.sessions, source.keyEvents);
  const pages = new Map<string, LeadPage>();
  for (const p of source.pages) {
    const key = pathOf(p.page);
    const seen = pages.get(key);
    pages.set(
      key,
      seen
        ? {
            page: key,
            sessions: seen.sessions + p.sessions,
            keyEvents: seen.keyEvents + p.keyEvents,
          }
        : { page: key, sessions: p.sessions, keyEvents: p.keyEvents },
    );
  }
  const per = Math.max(1, months);
  const byKeyword: Record<string, KeywordLeads> = {};
  let total = 0;
  let fromPage = 0;
  for (const row of rows) {
    if (row.missedClicks <= 0) continue;
    const key = row.query.toLowerCase();
    const url = landing[key];
    const page = url ? pages.get(pathOf(url)) : undefined;
    const own = page && page.sessions >= MIN_PAGE_SESSIONS;
    const rate = own ? rateOf(page.sessions, page.keyEvents) : siteRate;
    const leads = (row.missedClicks * rate) / per;
    total += leads;
    if (own) fromPage += 1;
    byKeyword[key] = {
      leads: Math.round(leads * 10) / 10,
      rate,
      page: own ? page.page : null,
    };
  }
  return {
    status: "ok",
    ...window,
    siteRate,
    perMonth: Math.round(total * 10) / 10,
    fromPage,
    byKeyword,
  };
}

/** Missed leads as people read them: one decimal under 10, whole numbers above. */
export function formatLeads(value: number): string {
  if (value > 0 && value < 0.1) return "under 0.1";
  return value < 10
    ? value.toFixed(1).replace(/\.0$/, "")
    : Math.round(value).toLocaleString("en-GB");
}
