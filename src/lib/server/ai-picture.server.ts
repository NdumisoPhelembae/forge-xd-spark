// The AI search picture: for each page, the searches where Google shows an AI
// Overview and whether the page's site is cited, its latest GEO score and the
// visits AI assistants send it. Brings the Google search checks, the GEO page
// check and Google Analytics together in one table. Server only.
import { first, rows } from "./db.server";
import { activeSiteId } from "./sites.server";
import type { SerpFeatures } from "../serp-features";
import type { PlanId } from "../plans";

type User = { id: number; plan: PlanId };

export type AiPageRow = {
  url: string;
  path: string;
  /** Searches this page is Google's main answer for, with what the last search check saw. */
  searches: Array<{ keyword: string; overview: boolean; cited: boolean }>;
  geo: { score: number; checkedOn: string } | null;
  aiVisits: number | null;
  aiFrom: string[];
  /** What to do next, in plain words, or null when nothing stands out. */
  nudge: string | null;
};

export type AiPicture = {
  siteUrl: string;
  rows: AiPageRow[];
  searchesChecked: number;
  withOverview: number;
  cited: number;
  /** Whether Google Analytics is connected, so missing AI visits read correctly. */
  analytics: boolean;
};

const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p);

function pathOf(url: string): string {
  try {
    return norm(new URL(url).pathname);
  } catch {
    return norm(url);
  }
}

function hostOf(url: string): string {
  try {
    return bare(new URL(url.includes("://") ? url : `https://${url}`).hostname);
  } catch {
    return "";
  }
}

/** The GEO check's own rule of thumb: below 70 a page usually misses parts AI answers lift from. */
export const GEO_GOOD = 70;

export function nudgeFor(r: Omit<AiPageRow, "nudge">): string | null {
  const shown = r.searches.filter((s) => s.overview);
  const notCited = shown.filter((s) => !s.cited);
  if (notCited.length && !r.geo)
    return `Google shows an AI Overview for ${notCited.length === 1 ? "a search" : `${notCited.length} searches`} this page ranks for and does not cite you. Run a GEO check.`;
  if (notCited.length && r.geo && r.geo.score < GEO_GOOD)
    return `Not cited in ${notCited.length === 1 ? "an AI Overview" : `${notCited.length} AI Overviews`}, GEO score ${r.geo.score}. Fix what the GEO check flagged.`;
  if (notCited.length)
    return `Ready for AI answers on paper but not cited yet. Check the cited sites answer the question more directly.`;
  if (r.geo && r.geo.score < GEO_GOOD)
    return `GEO score ${r.geo.score}, below ${GEO_GOOD}. Open the check and fix what it flagged so AI answers can quote this page.`;
  if ((r.aiVisits ?? 0) > 0 && !r.geo)
    return "AI assistants already send visitors here. Run a GEO check to keep it citable.";
  return null;
}

export async function aiPicture(user: User): Promise<AiPicture | null> {
  // AI search on Free is the GEO page check only; this picture uses paid Google search checks.
  if (user.plan === "free") return null;
  const siteId = await activeSiteId(user.id);
  if (!siteId) return null;
  const site = await first<{ url: string }>("SELECT url FROM sites WHERE id = ?", [siteId]);
  if (!site) return null;
  const host = hostOf(site.url);
  const base = (site.url.includes("://") ? site.url : `https://${site.url}`).replace(/\/+$/, "");
  const byPath = new Map<string, Omit<AiPageRow, "nudge">>();
  const rowFor = (url: string) => {
    const path = pathOf(url);
    let r = byPath.get(path);
    if (!r) {
      r = {
        url: url.startsWith("/") ? `${base}${url}` : url,
        path,
        searches: [],
        geo: null,
        aiVisits: null,
        aiFrom: [],
      };
      byPath.set(path, r);
    }
    return r;
  };

  // 1. Searches and the page Google shows for each, with the last search check's AI Overview.
  const { latestTrends } = await import("./gsc-trends.server");
  const landing = (await latestTrends(siteId).catch(() => null))?.trends.landing ?? {};
  const keywords = Object.keys(landing).slice(0, 200);
  let searchesChecked = 0;
  let withOverview = 0;
  let cited = 0;
  if (keywords.length) {
    const { cpcLocation } = await import("./gap-cpc.server");
    const m = await first<{ location: number }>(
      "SELECT location FROM matrix_settings WHERE site_id = ?",
      [siteId],
    );
    const location = (await cpcLocation(siteId).catch(() => null)) ?? m?.location ?? null;
    const list = location
      ? await rows<{ keyword: string; features: string | SerpFeatures }>(
          `SELECT keyword, features FROM dfs_serp
            WHERE location = ? AND features IS NOT NULL
              AND fetched_at > UTC_TIMESTAMP() - INTERVAL 45 DAY
              AND keyword IN (${keywords.map(() => "?").join(",")})
            ORDER BY id DESC`,
          [location, ...keywords],
        )
      : [];
    const seen = new Set<string>();
    for (const r of list) {
      const k = r.keyword.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      let f: SerpFeatures;
      try {
        f = (typeof r.features === "string" ? JSON.parse(r.features) : r.features) as SerpFeatures;
      } catch {
        continue;
      }
      const page = landing[k];
      if (!page || !Array.isArray(f?.aiCited)) continue;
      const isCited = f.aiCited.some((d) => d === host || d.endsWith(`.${host}`));
      searchesChecked += 1;
      if (f.aiOverview) withOverview += 1;
      if (isCited) cited += 1;
      rowFor(page).searches.push({ keyword: k, overview: f.aiOverview, cited: isCited });
    }
  }

  // 2. Visits AI assistants sent, from the latest Google Analytics report.
  const { latestReportFor } = await import("./analytics.server");
  const report = await latestReportFor(siteId).catch(() => null);
  if (report) {
    for (const p of report.ai.pages) {
      const r = rowFor(p.page);
      r.aiVisits = (r.aiVisits ?? 0) + p.sessions;
      r.aiFrom = [...new Set([...r.aiFrom, ...(p.assistants ?? [])])];
    }
    for (const r of byPath.values()) r.aiVisits ??= 0;
  }

  // 3. The latest GEO check of each page on this site.
  const checks = await rows<{ url: string; result: string | null; created_at: Date | string }>(
    `SELECT url, result, created_at FROM geo_checks
      WHERE user_id = ? AND result IS NOT NULL ORDER BY id DESC LIMIT 300`,
    [user.id],
  );
  const scored = new Set<string>();
  for (const c of checks) {
    if (hostOf(c.url) !== host) continue;
    const path = pathOf(c.url);
    if (scored.has(path)) continue;
    scored.add(path);
    try {
      const score = (JSON.parse(c.result ?? "{}") as { score?: number }).score;
      if (typeof score !== "number") continue;
      const day = (
        c.created_at instanceof Date ? c.created_at.toISOString() : String(c.created_at)
      ).slice(0, 10);
      rowFor(c.url).geo = { score, checkedOn: day };
    } catch {
      // Skip a broken row.
    }
  }

  const weight = (r: Omit<AiPageRow, "nudge">) =>
    r.searches.filter((s) => s.overview && !s.cited).length * 10 +
    r.searches.filter((s) => s.overview).length * 3 +
    (r.aiVisits ?? 0);
  const out = [...byPath.values()]
    .filter((r) => r.searches.some((s) => s.overview) || (r.aiVisits ?? 0) > 0 || r.geo)
    .map((r) => ({ ...r, nudge: nudgeFor(r) }))
    .sort((a, b) => weight(b) - weight(a) || (b.geo?.score ?? 0) - (a.geo?.score ?? 0));
  return {
    siteUrl: site.url,
    rows: out.slice(0, 50),
    searchesChecked,
    withOverview,
    cited,
    analytics: Boolean(report),
  };
}
