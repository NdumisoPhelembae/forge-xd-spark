// Cannibalisation finder (Keyword Research and Mapping Playbook: one
// keyphrase per page). Finds searches where two or more pages of the same
// site rank, from real Search Console data. Pure, safe on client and server.

import { isBranded } from "./visibility-gap";

export type PageRow = {
  query: string;
  page: string;
  clicks: number;
  impressions: number;
  position: number;
};

export type CompetingPage = {
  page: string;
  clicks: number;
  impressions: number;
  position: number;
  /** Share of the search's impressions. */
  share: number;
  main: boolean;
  /** The search this page earns the most from across the whole site. */
  mainQuery?: string;
};

export type CannibalGroup = {
  query: string;
  impressions: number;
  clicks: number;
  pages: CompetingPage[];
  /** Impressions going to pages other than the main one. */
  splitImpressions: number;
  severity: "high" | "medium";
  /** Days in the last 28 when Google changed which page it showed first; null when not checked. */
  swaps?: number | null;
  /** Intent labels for the searches compared, from search intent data. */
  intents?: Record<string, string>;
  /** Filled in when the result is read, from the stored Google results. */
  verdict?: Verdict;
  reason?: string;
  /** Results shared by the two main searches' top 10; null when not compared. */
  overlap?: number | null;
  compared?: [string, string] | null;
};

export type CannibalOptions = {
  brandTerms: string[];
  /** Searches below this many impressions are ignored. */
  minImpressions: number;
  /** A page counts as competing when it gets at least this share of the impressions. */
  minShare: number;
};

export const CANNIBAL_DEFAULTS: Omit<CannibalOptions, "brandTerms"> = {
  minImpressions: 100,
  minShare: 0.1,
};

/** The same page with a #section link counts once. */
export function normalisePage(url: string): string {
  return url.split("#")[0] ?? url;
}

export function findCannibalisation(rows: PageRow[], options: CannibalOptions): CannibalGroup[] {
  const byQuery = new Map<
    string,
    Map<string, { clicks: number; impressions: number; weighted: number }>
  >();
  for (const row of rows) {
    if (!row.query || row.impressions <= 0) continue;
    const pages = byQuery.get(row.query) ?? new Map();
    const page = normalisePage(row.page);
    const current = pages.get(page) ?? { clicks: 0, impressions: 0, weighted: 0 };
    current.clicks += row.clicks;
    current.impressions += row.impressions;
    current.weighted += row.position * row.impressions;
    pages.set(page, current);
    byQuery.set(row.query, pages);
  }

  const groups: CannibalGroup[] = [];
  for (const [query, pages] of byQuery) {
    if (isBranded(query, options.brandTerms)) continue;
    const list = [...pages.entries()].map(([page, p]) => ({
      page,
      clicks: p.clicks,
      impressions: p.impressions,
      position: p.impressions ? p.weighted / p.impressions : 0,
    }));
    const impressions = list.reduce((sum, p) => sum + p.impressions, 0);
    if (impressions < options.minImpressions) continue;
    const competing = list
      .map((p) => ({ ...p, share: p.impressions / impressions }))
      .filter((p) => p.share >= options.minShare);
    if (competing.length < 2) continue;
    // The main page earns the most clicks; on a tie, the better position.
    competing.sort((a, b) => b.clicks - a.clicks || a.position - b.position);
    const pagesOut: CompetingPage[] = competing.map((p, i) => ({ ...p, main: i === 0 }));
    const split = pagesOut.filter((p) => !p.main).reduce((sum, p) => sum + p.impressions, 0);
    groups.push({
      query,
      impressions,
      clicks: list.reduce((sum, p) => sum + p.clicks, 0),
      pages: pagesOut,
      splitImpressions: split,
      severity: split / impressions >= 0.3 ? "high" : "medium",
    });
  }
  return groups.sort((a, b) => b.splitImpressions - a.splitImpressions);
}

// ---------- intent aware verdicts ----------
//
// Ndumiso, 4 December 2026: two pages ranking for the same words are not
// always competing. "What is an order block" and "how to trade order blocks"
// answer different questions. A search is only flagged as competing when the
// evidence says Google treats the two pages as answers to one question.

export type Verdict = "competing" | "watch" | "different" | "low";

export const VERDICT_ORDER: Verdict[] = ["competing", "watch", "different", "low"];

/** Both pages must average this position or better to compete. */
export const TOP_POSITION = 20;
/** Days in the last 28 that Google changed its first page, from which it counts as unsure. */
export const SWAP_DAYS = 3;
/** Shared results in the two top 10s from which Google sees one intent (Ndumiso: 4 of 10). */
export const SAME_INTENT_OVERLAP = 4;

/** The search each page earns most from: clicks, then impressions. Brand searches are skipped. */
export function mainQueries(rows: PageRow[], brandTerms: string[]): Map<string, string> {
  const best = new Map<string, { query: string; clicks: number; impressions: number }>();
  for (const row of rows) {
    if (!row.query || isBranded(row.query, brandTerms)) continue;
    const page = normalisePage(row.page);
    const current = best.get(page);
    if (
      !current ||
      row.clicks > current.clicks ||
      (row.clicks === current.clicks && row.impressions > current.impressions)
    )
      best.set(page, { query: row.query, clicks: row.clicks, impressions: row.impressions });
  }
  return new Map([...best].map(([page, b]) => [page, b.query]));
}

/** The main page and its strongest rival, when both rank in the top 20. */
export function contenders(group: CannibalGroup): [CompetingPage, CompetingPage] | null {
  const main = group.pages.find((p) => p.main);
  if (!main || main.position > TOP_POSITION) return null;
  const rival = group.pages
    .filter((p) => !p.main && p.position <= TOP_POSITION)
    .sort((a, b) => b.impressions - a.impressions)[0];
  return rival ? [main, rival] : null;
}

export type DailyRow = { date: string; query: string; page: string; position: number };

/** For each search, how many times the page Google showed first changed from one day to the next. */
export function countSwaps(rows: DailyRow[]): Map<string, number> {
  const leaders = new Map<string, Map<string, { page: string; position: number }>>();
  for (const r of rows) {
    const days = leaders.get(r.query) ?? new Map();
    const page = normalisePage(r.page);
    const current = days.get(r.date);
    if (!current || r.position < current.position) days.set(r.date, { page, position: r.position });
    leaders.set(r.query, days);
  }
  const out = new Map<string, number>();
  for (const [query, days] of leaders) {
    const ordered = [...days.entries()].sort(([a], [b]) => a.localeCompare(b));
    let swaps = 0;
    for (let i = 1; i < ordered.length; i += 1)
      if (ordered[i]![1].page !== ordered[i - 1]![1].page) swaps += 1;
    out.set(query, swaps);
  }
  return out;
}

/** A URL reduced to host and path, so http, www and trailing slashes compare equal. */
export function urlKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

/** Results shared by two top 10 lists; null when either list is too short to judge. */
export function resultOverlap(a: string[], b: string[]): number | null {
  const top = (list: string[]) => [...new Set(list.map(urlKey))].slice(0, 10);
  const x = top(a);
  const y = new Set(top(b));
  if (x.length < 5 || y.size < 5) return null;
  return x.filter((u) => y.has(u)).length;
}

const quote = (q: string) => `"${q}"`;

/**
 * The verdict for one group. `serps` holds the top results stored for each
 * search; a missing search means Google's results are not compared yet.
 */
export function judge(
  group: CannibalGroup,
  serps: Map<string, string[]>,
): { verdict: Verdict; reason: string; overlap: number | null; compared: [string, string] | null } {
  const pair = contenders(group);
  if (!pair) {
    const low = group.pages.filter((p) => p.position > TOP_POSITION);
    const worst = low.sort((a, b) => b.position - a.position)[0];
    return {
      verdict: "low",
      reason: worst
        ? `Only one page ranks in the top ${TOP_POSITION}. The other sits at position ${Math.round(worst.position)}, too low to take clicks from it.`
        : `Only one page ranks in the top ${TOP_POSITION}.`,
      overlap: null,
      compared: null,
    };
  }
  const [main, rival] = pair;
  if (!main.mainQuery || !rival.mainQuery)
    return {
      verdict: "watch",
      reason: "Checked before search intent was read. This updates with the next check.",
      overlap: null,
      compared: null,
    };
  const a = main.mainQuery ?? group.query;
  const b = rival.mainQuery ?? group.query;
  const swaps = group.swaps ?? null;
  if (a.toLowerCase() === b.toLowerCase())
    return {
      verdict: "competing",
      reason: `Both pages earn the most from the same search, ${quote(a)}.`,
      overlap: null,
      compared: null,
    };
  if (swaps !== null && swaps >= SWAP_DAYS)
    return {
      verdict: "competing",
      reason: `Google changed which page it shows first ${swaps} times in the last 28 days. It cannot decide between them.`,
      overlap: null,
      compared: [a, b],
    };
  const ra = serps.get(a.toLowerCase());
  const rb = serps.get(b.toLowerCase());
  const overlap = ra && rb ? resultOverlap(ra, rb) : null;
  if (overlap !== null && overlap >= SAME_INTENT_OVERLAP)
    return {
      verdict: "competing",
      reason: `Google shows ${overlap} of the same 10 results for ${quote(a)} and ${quote(b)}, so it treats them as one question.`,
      overlap,
      compared: [a, b],
    };
  if (overlap !== null)
    return {
      verdict: "different",
      reason: `Google shows ${overlap === 0 ? "none" : overlap} of the same 10 results for ${quote(a)} and ${quote(b)}, so each page answers a different question.`,
      overlap,
      compared: [a, b],
    };
  return {
    verdict: "watch",
    reason:
      swaps !== null && swaps > 0
        ? `Google changed which page it shows first ${swaps === 1 ? "once" : `${swaps} times`} in the last 28 days. Google's results for ${quote(a)} and ${quote(b)} are not compared yet.`
        : `Google's results for ${quote(a)} and ${quote(b)} are not compared yet.`,
    overlap: null,
    compared: [a, b],
  };
}

/** Adds the verdict to every group. */
export function judgeAll(groups: CannibalGroup[], serps: Map<string, string[]>): CannibalGroup[] {
  return groups.map((g) => ({ ...g, ...judge(g, serps) }));
}

/** The searches whose Google results are needed to judge these groups. */
export function searchesToCompare(groups: CannibalGroup[]): string[] {
  const out: string[] = [];
  for (const g of groups) {
    const pair = contenders(g);
    if (!pair) continue;
    const [a, b] = pair.map((p) => (p.mainQuery ?? g.query).toLowerCase());
    if (a === b || (g.swaps ?? 0) >= SWAP_DAYS) continue;
    out.push(a!, b!);
  }
  return [...new Set(out)];
}
