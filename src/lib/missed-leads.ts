// Missed leads for the Visibility Gap: each keyword's missed clicks times the
// organic conversion rate (share of Google search visits with a key event, from
// Google Analytics) of the page that ranks for it. Pages with too few visits to judge
// use the site's organic rate. Pure functions, safe on the client and the
// server. Rules: docs/seo-tool-build-guide.md, Analytics section.
import { cleanPage } from "./ai-referrals";
import type { ScoredRow } from "./visibility-gap";

/** A page needs this many visits from Google search in 28 days for its own rate. */
export const MIN_PAGE_SESSIONS = 30;
/** And the site as a whole, for the fallback rate. */
export const MIN_SITE_SESSIONS = 30;
/**
 * Above this share of visits converting, a key event is almost certainly one
 * that fires on ordinary visits (page_view, scroll, session_start), not a lead.
 */
export const SUSPECT_RATE = 0.5;

export type LeadPage = { page: string; sessions: number; keySessions: number };

export type LeadSource = {
  start: string;
  end: string;
  sessions: number;
  /** Visits from Google search with at least one key event. */
  keySessions: number;
  pages: LeadPage[];
  /** Key events anywhere on the property, to tell "none set up" from "none from search". */
  propertyKeyEvents: number;
  /** The property's key event names, when known. */
  keyEventNames?: string[] | undefined;
};

export type KeywordLeads = {
  /** Missed leads a month. */
  leads: number;
  /** Share of Google search visits with a key event, used for this keyword. */
  rate: number;
  /** Path of the page whose rate was used, or null for the site rate. */
  page: string | null;
};

type Window = { start: string; end: string; keyEventNames?: string[] | undefined };

export type MissedLeads =
  | ({ status: "no_key_events" } & Window)
  | ({ status: "few_visits"; sessions: number } & Window)
  /** Report pulled before visits with a key event were read; a fresh pull is on its way. */
  | ({ status: "updating" } & Window)
  /** Key events fire on most visits, so they are not leads. */
  | ({ status: "suspect"; siteRate: number } & Window)
  | ({
      status: "ok";
      /** Share of Google search visits with a key event, across the site. */
      siteRate: number;
      /** Non branded missed leads a month. */
      perMonth: number;
      /** Keywords priced with their own page's rate. */
      fromPage: number;
      /** Keywords whose ranking page is known (zero until the first trends pull with pages). */
      mapped: number;
      /** By lower case keyword, for every scored keyword with missed clicks. */
      byKeyword: Record<string, KeywordLeads>;
      /** Visits from Google search and those with a key event, for the Experimental range. */
      sessions?: number;
      keySessions?: number;
      /** Experimental: missed leads as a low to high range, in money when a lead's value is known. */
      worth?: import("./lead-worth").Worth | null;
    } & Window);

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

const rateOf = (sessions: number, keySessions: number) => Math.min(1, keySessions / sessions);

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
  const window: Window = {
    start: source.start,
    end: source.end,
    keyEventNames: source.keyEventNames,
  };
  if (source.propertyKeyEvents <= 0) return { status: "no_key_events", ...window };
  if (source.sessions < MIN_SITE_SESSIONS)
    return { status: "few_visits", ...window, sessions: source.sessions };
  const siteRate = rateOf(source.sessions, source.keySessions);
  if (siteRate > SUSPECT_RATE) return { status: "suspect", ...window, siteRate };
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
            keySessions: seen.keySessions + p.keySessions,
          }
        : { page: key, sessions: p.sessions, keySessions: p.keySessions },
    );
  }
  const per = Math.max(1, months);
  const byKeyword: Record<string, KeywordLeads> = {};
  let total = 0;
  let fromPage = 0;
  let mapped = 0;
  for (const row of rows) {
    if (row.missedClicks <= 0) continue;
    const key = row.query.toLowerCase();
    const url = landing[key];
    if (url) mapped += 1;
    const page = url ? pages.get(pathOf(url)) : undefined;
    const own = page && page.sessions >= MIN_PAGE_SESSIONS;
    const rate = own ? rateOf(page.sessions, page.keySessions) : siteRate;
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
    sessions: source.sessions,
    keySessions: source.keySessions,
    fromPage,
    mapped,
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

/** A rate as people read it: 2.1%, or 0.04% when tiny. */
export function formatRate(rate: number): string {
  const p = rate * 100;
  return `${p > 0 && p < 0.1 ? p.toFixed(2) : p.toFixed(1)}%`;
}

/** Converting rates for turning any click count into leads: per page, with the site rate as fallback. */
export type LeadRates = {
  start: string;
  end: string;
  siteRate: number;
  /** Rate by page path, only for pages with enough visits to judge. */
  pages: Record<string, number>;
};

/** Rates to price clicks in leads, or null when leads cannot be judged (none set up, too few visits, suspect). */
export function leadRates(source: LeadSource): LeadRates | null {
  if (source.propertyKeyEvents <= 0 || source.sessions < MIN_SITE_SESSIONS) return null;
  const siteRate = rateOf(source.sessions, source.keySessions);
  if (siteRate > SUSPECT_RATE) return null;
  const sums = new Map<string, { sessions: number; keySessions: number }>();
  for (const p of source.pages) {
    const key = pathOf(p.page);
    const s = sums.get(key) ?? { sessions: 0, keySessions: 0 };
    s.sessions += p.sessions;
    s.keySessions += p.keySessions;
    sums.set(key, s);
  }
  const pages: Record<string, number> = {};
  for (const [k, s] of sums)
    if (s.sessions >= MIN_PAGE_SESSIONS) pages[k] = rateOf(s.sessions, s.keySessions);
  return { start: source.start, end: source.end, siteRate, pages };
}

/** Leads for a number of clicks on a page (or the whole site when no page is given). */
export function leadsAt(rates: LeadRates, page: string | null, clicks: number): number {
  const rate = page ? (rates.pages[pathOf(page)] ?? rates.siteRate) : rates.siteRate;
  return Math.round(clicks * rate * 10) / 10;
}
