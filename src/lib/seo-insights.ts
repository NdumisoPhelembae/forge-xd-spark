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

export type LinkSuggestion = {
  from: string;
  title: string;
  /** Why this page: it ranks for related searches, or its title shares the words. */
  reason: string;
};

export type QuickWin = {
  /** The page Google shows most for this search (from query and page data). */
  page?: string;
  /** Internal links pointing to that page in the latest crawl. */
  inlinks?: number;
  /** Your pages that should link to it with the search as anchor text. */
  links?: LinkSuggestion[];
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

export type MapRow = {
  page: string;
  /** The search this page wins most clicks for (then impressions), brand searches left out. */
  keyword: string | null;
  position: number | null;
  clicks: number;
  impressions: number;
  /** Other searches the page shows for. */
  others: number;
  /** Share of the page's impressions the main keyword holds. */
  focus: number;
  flag: "split" | "scattered" | "none" | null;
  /** For split: the other page with the same main keyword. */
  sharedWith?: string;
};

export type KeywordMap = {
  rows: MapRow[];
  /** Searches with real demand where none of your pages reaches the top 20. */
  unserved: Array<{ query: string; impressions: number; position: number }>;
};

export type Trends = {
  /** One main keyword per page (Keyword Research and Mapping Playbook), from the current window. */
  keywordMap?: KeywordMap;
  /** Pages to ask Google about in the weekly indexing check, most likely problems first. */
  inspect?: string[];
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

// ---------- Internal link suggestions ----------

const STOP = new Set(
  "a an and are as at be best by can do does for from how i in is it of on or the to what when where which who why with you your vs".split(
    " ",
  ),
);

export function words(text: string): string[] {
  return [
    ...new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .split(" ")
        .filter((w) => w.length > 1 && !STOP.has(w)),
    ),
  ];
}

const norm = (u: string) => u.replace(/#.*$/, "").replace(/\/+$/, "").toLowerCase();

export type InventoryPage = { u: string; t: string; l: number[] };
export type QueryPage = { query: string; page: string; impressions: number };

/**
 * For each quick win: the page that ranks, how many internal links point to
 * it, and up to five of your pages that should link to it. A good source page
 * already ranks for searches sharing the quick win's words (Google sees it as
 * on topic) or has those words in its title, and does not link there yet.
 */
export function addLinkSuggestions(
  wins: QuickWin[],
  pairs: QueryPage[],
  inventory: InventoryPage[],
): QuickWin[] {
  const index = new Map(inventory.map((p, i) => [norm(p.u), i]));
  const inbound = new Map<number, number>();
  for (const p of inventory) for (const t of p.l) inbound.set(t, (inbound.get(t) ?? 0) + 1);
  const pageWords = inventory.map((p) => {
    let path = p.u;
    try {
      path = new URL(p.u).pathname;
    } catch {
      // Keep the address.
    }
    return new Set(words(`${p.t} ${path}`));
  });
  // Pages Google shows for each search word, with impressions.
  const topical = new Map<string, Map<number, number>>();
  for (const pr of pairs) {
    const i = index.get(norm(pr.page));
    if (i === undefined) continue;
    for (const w of words(pr.query)) {
      const m = topical.get(w) ?? new Map<number, number>();
      m.set(i, (m.get(i) ?? 0) + pr.impressions);
      topical.set(w, m);
    }
  }
  const best = new Map<string, QueryPage>();
  for (const pr of pairs) {
    const key = pr.query.toLowerCase();
    if ((best.get(key)?.impressions ?? -1) < pr.impressions) best.set(key, pr);
  }
  return wins.map((w) => {
    const ranking = best.get(w.query.toLowerCase());
    // No crawl yet: say which page ranks, leave the links to the next site audit.
    if (!inventory.length) return ranking ? { ...w, page: ranking.page } : w;
    if (!ranking) return { ...w, links: [] };
    const target = index.get(norm(ranking.page));
    const qw = words(w.query);
    if (target === undefined || !qw.length) return { ...w, page: ranking.page, links: [] };
    const need = Math.max(1, Math.ceil(qw.length / 2));
    const scored: Array<{ i: number; score: number; reason: string }> = [];
    inventory.forEach((p, i) => {
      if (i === target || p.l.includes(target)) return;
      const shared = qw.filter((x) => pageWords[i]!.has(x)).length;
      const reach = qw.reduce((s, x) => s + (topical.get(x)?.get(i) ?? 0), 0);
      if (shared < need && reach === 0) return;
      const reason =
        reach > 0
          ? `Ranks for related searches (${reach.toLocaleString("en-GB")} impressions)`
          : "Its title covers the same topic";
      scored.push({ i, score: reach + shared * 50, reason });
    });
    scored.sort((a, b) => b.score - a.score);
    return {
      ...w,
      page: ranking.page,
      inlinks: inbound.get(target) ?? 0,
      links: scored.slice(0, 5).map((c) => ({
        from: inventory[c.i]!.u,
        title: inventory[c.i]!.t,
        reason: c.reason,
      })),
    };
  });
}

/**
 * Pages for the weekly indexing check, at most `limit`: crawled pages with no
 * impressions in 28 days first (the likeliest to be missing from Google), then
 * the pages that earn the most clicks, then quick win pages.
 */
export function pagesToInspect(
  inventory: InventoryPage[],
  pagesNow: GscRow[],
  wins: QuickWin[],
  limit = 150,
): string[] {
  const seen = new Set(pagesNow.filter((p) => p.impressions > 0).map((p) => norm(p.key)));
  const out: string[] = [];
  const add = (u: string) => {
    if (out.length < limit && !out.some((x) => norm(x) === norm(u))) out.push(u);
  };
  for (const p of inventory) if (!seen.has(norm(p.u)) && out.length < limit * 0.5) add(p.u);
  for (const p of [...pagesNow].sort((a, b) => b.clicks - a.clicks).slice(0, 50)) add(p.key);
  for (const w of wins) if (w.page) add(w.page);
  return out;
}

// ---------- Indexing (Search Console URL Inspection) ----------

export type Inspection = {
  url: string;
  verdict: string;
  coverage: string;
  robots: string | null;
  lastCrawl: string | null;
  googleCanonical: string | null;
  userCanonical: string | null;
  checkedAt: string;
};

export type IndexIssue = { key: string; label: string; fix: string; serious: boolean };

const ISSUES: Array<{ test: RegExp; issue: IndexIssue }> = [
  {
    test: /crawled.*not indexed/i,
    issue: {
      key: "crawled",
      label: "Crawled, not indexed",
      serious: true,
      fix: "Google read the page and chose not to index it. Make it clearly better than what already ranks (depth, examples, original detail), link to it from related pages, then ask for indexing in Search Console.",
    },
  },
  {
    test: /discovered.*not indexed/i,
    issue: {
      key: "discovered",
      label: "Discovered, not indexed",
      serious: true,
      fix: "Google knows the address but has not crawled it yet. Link to it from strong pages and the sitemap, and check the server is fast and not refusing Googlebot.",
    },
  },
  {
    test: /unknown to google/i,
    issue: {
      key: "unknown",
      label: "Unknown to Google",
      serious: true,
      fix: "Google has never seen this page. Add it to your sitemap and link to it from pages that are indexed.",
    },
  },
  {
    test: /noindex/i,
    issue: {
      key: "noindex",
      label: "Excluded by noindex",
      serious: false,
      fix: "The page tells Google not to index it. If it should rank, remove the noindex tag (often a setting in your SEO plugin).",
    },
  },
  {
    test: /canonical/i,
    issue: {
      key: "canonical",
      label: "Google chose another page",
      serious: false,
      fix: "Google treats this page as a duplicate and indexes another one. If this page should rank, make its content distinct and point its canonical to itself; otherwise redirect it with a 301.",
    },
  },
  {
    test: /robots/i,
    issue: {
      key: "robots",
      label: "Blocked by robots.txt",
      serious: true,
      fix: "robots.txt stops Google from crawling this page. Remove the Disallow rule that covers it.",
    },
  },
  {
    test: /soft 404/i,
    issue: {
      key: "soft404",
      label: "Soft 404",
      serious: true,
      fix: "Google thinks the page is empty or an error. Add real content, or return a 404 or a 301 redirect.",
    },
  },
  {
    test: /404|not found/i,
    issue: {
      key: "notfound",
      label: "Not found",
      serious: true,
      fix: "The page returns an error. Restore it, or 301 redirect it to the closest live page and update links to it.",
    },
  },
  {
    test: /redirect/i,
    issue: {
      key: "redirect",
      label: "Redirects",
      serious: false,
      fix: "The address redirects, so the target is indexed instead. Update internal links to point at the final address.",
    },
  },
];

/** Indexed pages pass; anything else is matched to a plain reason and fix. */
export function indexIssue(i: Pick<Inspection, "verdict" | "coverage">): IndexIssue | null {
  if (i.verdict === "PASS") return null;
  const hit = ISSUES.find((x) => x.test.test(i.coverage));
  return (
    hit?.issue ?? {
      key: "other",
      label: i.coverage || "Not indexed",
      serious: false,
      fix: "Open the page in Search Console's URL Inspection to see Google's full reason.",
    }
  );
}

// ---------- Keyword map ----------

/**
 * The site's keyword map from Search Console: each page's main keyword, how
 * focused the page is, pages that share a main keyword (one keyphrase per page),
 * crawled pages that rank for nothing, and searches with no page in the top 20.
 */
export function buildKeywordMap(
  pairs: Array<QueryPage & { clicks?: number; position?: number }>,
  inventory: InventoryPage[],
  brandTerms: string[],
): KeywordMap {
  const byPage = new Map<
    string,
    { page: string; total: number; list: Array<QueryPage & { clicks: number; position: number }> }
  >();
  for (const p of pairs) {
    if (isBranded(p.query, brandTerms)) continue;
    const key = norm(p.page);
    const e = byPage.get(key) ?? { page: p.page, total: 0, list: [] };
    e.total += p.impressions;
    e.list.push({ ...p, clicks: p.clicks ?? 0, position: p.position ?? 0 });
    byPage.set(key, e);
  }
  const rows: MapRow[] = [...byPage.values()].map((e) => {
    const main = [...e.list].sort(
      (a, b) => b.clicks - a.clicks || b.impressions - a.impressions,
    )[0]!;
    const focus = e.total ? main.impressions / e.total : 0;
    return {
      page: e.page,
      keyword: main.query,
      position: Math.round(main.position * 10) / 10,
      clicks: e.list.reduce((s, x) => s + x.clicks, 0),
      impressions: e.total,
      others: e.list.length - 1,
      focus: Math.round(focus * 100) / 100,
      flag: e.list.length >= 5 && focus < 0.1 ? "scattered" : null,
    };
  });
  // Pages that share a main keyword: the one with fewer clicks is flagged.
  const owner = new Map<string, MapRow>();
  for (const r of [...rows].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)) {
    const k = r.keyword!.toLowerCase();
    const first = owner.get(k);
    if (first) {
      r.flag = "split";
      r.sharedWith = first.page;
    } else owner.set(k, r);
  }
  // Crawled pages Google shows for nothing at all.
  for (const p of inventory)
    if (!byPage.has(norm(p.u)))
      rows.push({
        page: p.u,
        keyword: null,
        position: null,
        clicks: 0,
        impressions: 0,
        others: 0,
        focus: 0,
        flag: "none",
      });
  const bestPos = new Map<string, { impressions: number; position: number }>();
  for (const p of pairs) {
    if (isBranded(p.query, brandTerms)) continue;
    const k = p.query.toLowerCase();
    const cur = bestPos.get(k) ?? { impressions: 0, position: Number.POSITIVE_INFINITY };
    cur.impressions += p.impressions;
    cur.position = Math.min(cur.position, p.position ?? Number.POSITIVE_INFINITY);
    bestPos.set(k, cur);
  }
  const unserved = [...bestPos.entries()]
    .filter(([, v]) => v.position > 20 && v.impressions >= 50)
    .map(([query, v]) => ({
      query,
      impressions: v.impressions,
      position: Math.round(v.position * 10) / 10,
    }))
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 30);
  rows.sort(
    (a, b) =>
      Number(Boolean(b.flag)) - Number(Boolean(a.flag)) ||
      b.clicks - a.clicks ||
      b.impressions - a.impressions,
  );
  return { rows: rows.slice(0, 2000), unserved };
}
