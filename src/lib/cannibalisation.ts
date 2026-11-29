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
};

export type CannibalGroup = {
  query: string;
  impressions: number;
  clicks: number;
  pages: CompetingPage[];
  /** Impressions going to pages other than the main one. */
  splitImpressions: number;
  severity: "high" | "medium";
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
