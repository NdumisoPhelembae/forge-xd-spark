// AI visibility gap (Ndumiso, 24 December 2026): the gap between ranking in
// Google and being used by Google's AI answers. A child of AI search, next to
// GEO (which stays as it is). Three parts:
// 1. Keywords where the site ranks on page 1, Google shows an AI Overview and
//    does not cite the site, with who it cites and how often across checks.
// 2. Which sites the AI Overviews cite most when the site is not cited.
// 3. Page level gaps from Search Console's generative AI data (scope
//    generativeAi, web search: AI Overviews and AI Mode together, by page only,
//    from 18 May 2026, no search terms or positions): pages with strong search
//    demand but almost no AI impressions, and pages AI shows a lot but people
//    rarely click from. Search Console figures are the user's own data, shown
//    only to them. Server only.
import { exec, first, rows } from "./db.server";
import type { PlanId } from "../plans";
import type { SerpFeatures } from "../serp-features";

type User = { id: number; plan: PlanId };

/** A page needs this many search impressions in the window to count as strong demand. */
export const DEMAND_MIN_IMPRESSIONS = 1000;
/** Under this share of its impressions from AI answers, a strong page counts as missing from them. */
export const AI_SHARE_LOW = 0.01;
/** AI impressions needed before a low AI click rate means anything. */
export const AI_SEEN_MIN_IMPRESSIONS = 200;
/** Under this AI click rate, a page AI shows a lot counts as rarely clicked. */
export const AI_CTR_LOW = 0.005;
/** The window for the page data: 28 settled days. */
const WINDOW_DAYS = 28;
/** The page data is refreshed at most once a day per site. */
const CACHE_HOURS = 24;

export type CitationKeyword = {
  keyword: string;
  /** The site's blue link at the last check. */
  rank: number | null;
  /** Sites the AI Overview cited at the last check, in order. */
  cited: string[];
  /** Weekly checks in the last 35 days, how many showed an AI Overview, and how many cited the site. */
  checks: number;
  withOverview: number;
  citedYou: number;
};

export type AiPage = {
  page: string;
  impressions: number;
  clicks: number;
  aiImpressions: number;
  aiClicks: number;
};

export type AiGap = {
  siteUrl: string;
  /** Search Console is connected for the site. */
  connected: boolean;
  /** Keywords checked on Google's results, and how many had an AI Overview. */
  checked: number;
  withOverview: number;
  citedCount: number;
  notCited: CitationKeyword[];
  competitors: Array<{ domain: string; keywords: number }>;
  pages: {
    window: { start: string; end: string } | null;
    totals: { clicks: number; impressions: number; aiClicks: number; aiImpressions: number } | null;
    /** Strong search demand, almost no AI impressions. */
    missing: AiPage[];
    /** AI shows the page a lot, people rarely click. */
    unclicked: AiPage[];
    /** Search Console could not give the AI data (not connected, no access, or Google's error). */
    error: string | null;
  };
};

const bare = (d: string) =>
  d
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#:]/)[0] ?? "";
const same = (d: string, host: string) => {
  const x = bare(d);
  return Boolean(host) && (x === host || x.endsWith(`.${host}`));
};

const isoDay = (offset: number, now = new Date()) =>
  new Date(now.getTime() - offset * 86_400_000).toISOString().slice(0, 10);

/** Page level gaps from two Search Console reads: all of web search, and its AI answers. */
export function pageGaps(
  overall: Array<{ page: string; clicks: number; impressions: number }>,
  ai: Array<{ page: string; clicks: number; impressions: number }>,
): Pick<AiGap["pages"], "missing" | "unclicked" | "totals"> {
  const aiBy = new Map(ai.map((r) => [r.page, r]));
  const all: AiPage[] = overall.map((r) => ({
    page: r.page,
    impressions: r.impressions,
    clicks: r.clicks,
    aiImpressions: aiBy.get(r.page)?.impressions ?? 0,
    aiClicks: aiBy.get(r.page)?.clicks ?? 0,
  }));
  // Pages only in the AI read (rare) still count for the AI side.
  for (const r of ai)
    if (!overall.some((o) => o.page === r.page))
      all.push({
        page: r.page,
        impressions: 0,
        clicks: 0,
        aiImpressions: r.impressions,
        aiClicks: r.clicks,
      });
  const missing = all
    .filter(
      (p) =>
        p.impressions >= DEMAND_MIN_IMPRESSIONS && p.aiImpressions / p.impressions < AI_SHARE_LOW,
    )
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 15);
  const unclicked = all
    .filter(
      (p) =>
        p.aiImpressions >= AI_SEEN_MIN_IMPRESSIONS && p.aiClicks / p.aiImpressions < AI_CTR_LOW,
    )
    .sort((a, b) => b.aiImpressions - a.aiImpressions)
    .slice(0, 15);
  const sum = (k: keyof AiPage) => all.reduce((s, p) => s + Number(p[k]), 0);
  return {
    missing,
    unclicked,
    totals: all.length
      ? {
          clicks: overall.reduce((s, r) => s + r.clicks, 0),
          impressions: overall.reduce((s, r) => s + r.impressions, 0),
          aiClicks: sum("aiClicks"),
          aiImpressions: sum("aiImpressions"),
        }
      : null,
  };
}

/** Who the AI Overviews cite when the site is not cited, most often first. */
export function citationShare(
  keywords: Array<{ cited: string[] }>,
  siteHost: string,
): Array<{ domain: string; keywords: number }> {
  const count = new Map<string, number>();
  for (const k of keywords)
    for (const d of new Set(k.cited.map(bare)))
      if (d && !same(d, siteHost)) count.set(d, (count.get(d) ?? 0) + 1);
  return [...count.entries()]
    .map(([domain, n]) => ({ domain, keywords: n }))
    .sort((a, b) => b.keywords - a.keywords || a.domain.localeCompare(b.domain))
    .slice(0, 10);
}

async function readPages(
  userId: number,
  siteId: number,
  property: string,
): Promise<{ window: { start: string; end: string }; overall: AiPage[]; ai: AiPage[] }> {
  const cached = await first<{ data: string; fresh: number }>(
    `SELECT data, fetched_at > UTC_TIMESTAMP() - INTERVAL ${CACHE_HOURS} HOUR AS fresh
       FROM ai_gap_pages WHERE site_id = ?`,
    [siteId],
  );
  if (cached && Number(cached.fresh)) {
    try {
      return JSON.parse(cached.data);
    } catch {
      // Read again.
    }
  }
  const gsc = await import("./search-console.server");
  const window = { start: isoDay(gsc.LAG_DAYS + WINDOW_DAYS - 1), end: isoDay(gsc.LAG_DAYS) };
  const read = async (scope: "overall" | "generativeAi") => {
    const data = await gsc.gsc(
      userId,
      `/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
      {
        startDate: window.start,
        endDate: window.end,
        type: "web",
        ...(scope === "generativeAi" ? { scope } : {}),
        dimensions: ["page"],
        rowLimit: 1000,
      },
    );
    return (
      (data["rows"] ?? []) as Array<{ keys?: string[]; clicks?: number; impressions?: number }>
    )
      .map((r) => ({
        page: String(r.keys?.[0] ?? ""),
        clicks: Number(r.clicks ?? 0),
        impressions: Number(r.impressions ?? 0),
        aiImpressions: 0,
        aiClicks: 0,
      }))
      .filter((r) => r.page);
  };
  const out = { window, overall: await read("overall"), ai: await read("generativeAi") };
  await exec(
    `INSERT INTO ai_gap_pages (site_id, data, fetched_at) VALUES (?, ?, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE data = VALUES(data), fetched_at = VALUES(fetched_at)`,
    [siteId, JSON.stringify(out)],
  );
  return out;
}

/** Everything the AI visibility gap tab shows for the active site. */
export async function aiGap(user: User): Promise<AiGap | null> {
  const { activeSiteId } = await import("./sites.server");
  const siteId = await activeSiteId(user.id);
  if (!siteId) return null;
  const site = await first<{ url: string; gsc_property: string | null }>(
    "SELECT url, gsc_property FROM sites WHERE id = ? AND user_id = ?",
    [siteId, user.id],
  );
  if (!site) return null;
  const host = bare(site.url);
  const gsc = await import("./search-console.server");
  const connected = Boolean(site.gsc_property) && (await gsc.isConnected(user.id));

  // Keywords: the Visibility Gap's weekly checks (paid plans).
  const { latestGapReport } = await import("./reports.server");
  const { gapSerpFeatures, cpcLocation, deviceFor } = await import("./gap-cpc.server");
  const report = await latestGapReport(user.id, siteId);
  const serp = report ? await gapSerpFeatures(report, user.plan).catch(() => undefined) : undefined;
  const entries = Object.entries(serp ?? {});
  const withOverview = entries.filter(([, c]) => c.aiOverview);
  const positionOf = new Map(report?.rows.map((r) => [r.query.toLowerCase(), r.position]) ?? []);
  const uncited = withOverview.filter(([, c]) => !c.aiCited.some((d) => same(d, host)));
  const page1 = uncited.filter(([k, c]) => {
    const rank = c.siteRank ?? positionOf.get(k) ?? null;
    return rank !== null && rank <= 10;
  });

  // How often each of those keywords showed an AI Overview and cited the site, over 35 days.
  const history = new Map<string, { checks: number; overview: number; cited: number }>();
  if (report && page1.length) {
    const location = await cpcLocation(report.site.id);
    if (location !== null) {
      const list = await rows<{ keyword: string; features: string }>(
        `SELECT keyword, features FROM dfs_serp
          WHERE location = ? AND device = ? AND features IS NOT NULL
            AND fetched_at > UTC_TIMESTAMP() - INTERVAL 35 DAY
            AND keyword IN (${page1.map(() => "?").join(",")})`,
        [location, await deviceFor(report.site.id), ...page1.map(([k]) => k)],
      );
      for (const r of list) {
        const k = r.keyword.toLowerCase();
        const h = history.get(k) ?? { checks: 0, overview: 0, cited: 0 };
        try {
          const f = JSON.parse(r.features) as SerpFeatures;
          h.checks += 1;
          if (f.aiOverview) h.overview += 1;
          if (f.aiOverview && f.aiCited.some((d) => same(d, host))) h.cited += 1;
        } catch {
          // Skip a broken row.
        }
        history.set(k, h);
      }
    }
  }
  const notCited: CitationKeyword[] = page1
    .map(([keyword, c]) => {
      const h = history.get(keyword);
      return {
        keyword,
        rank: c.siteRank ?? null,
        cited: c.aiCited.slice(0, 6),
        checks: h?.checks ?? 1,
        withOverview: h?.overview ?? 1,
        citedYou: h?.cited ?? 0,
      };
    })
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));

  // Page level gaps from Search Console's generative AI data.
  let pages: AiGap["pages"] = {
    window: null,
    totals: null,
    missing: [],
    unclicked: [],
    error: connected
      ? null
      : "Connect Search Console to see how Google's AI answers use your pages.",
  };
  if (connected && site.gsc_property) {
    try {
      const read = await readPages(user.id, siteId, site.gsc_property);
      pages = { window: read.window, ...pageGaps(read.overall, read.ai), error: null };
    } catch (error) {
      pages.error =
        error instanceof gsc.GscError
          ? error.message
          : "Search Console's AI data could not be read just now. Please try again later.";
      if (!(error instanceof gsc.GscError)) console.error("AI visibility gap pages failed:", error);
    }
  }

  return {
    siteUrl: site.url,
    connected,
    checked: entries.length,
    withOverview: withOverview.length,
    citedCount: withOverview.length - uncited.length,
    notCited,
    competitors: citationShare(
      uncited.map(([, c]) => ({ cited: c.aiCited })),
      host,
    ),
    pages,
  };
}
