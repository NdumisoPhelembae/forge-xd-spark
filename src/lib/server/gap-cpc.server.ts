// Automatic cost per click for the Visibility Gap (paid plans). Each site picks
// the country its customers search from; its 10 keywords with the most missed
// clicks are queued
// for the grouped daily search volume task, whose results already carry Google
// Ads cost per click. Results are shared across accounts and kept 30 days, so a
// keyword and country is paid for at most once a month. Server only.
import { exec, first, rows } from "./db.server";
import type { SerpFeatures } from "../serp-features";
import { COUNTRIES } from "../matrix";
import { planFor, type PlanId } from "../plans";
import {
  analyse,
  ESTIMATE_KEY,
  isBranded,
  typicalCpc,
  type CpcMap,
  type SerpMap,
} from "../visibility-gap";
import type { LastCheck } from "../last-check";
import type { StoredGapReport } from "./reports.server";

/** Keywords priced per site: the ones with the most missed clicks (Ndumiso, 30 November 2026). */
export const MAX_CPC_KEYWORDS = 10;

export class CpcError extends Error {}

export type CpcState = {
  available: boolean;
  /** The country prices are for; null until one is chosen. */
  location: number | null;
  /** Listed keywords still waiting for a price. */
  waiting: number;
  /** The country the site's search impressions come from most: the default to offer. */
  suggested?: number | null;
  /**
   * The site's estimated cost per click in that country, used for keywords with
   * no Google Ads price when no average is typed. null until it has been worked out.
   */
  estimate?: CpcEstimate | null;
};

export type CpcEstimate = {
  /** null when the site ranks for nothing advertisers bid on in that country. */
  cpc: number | null;
  /** Priced searches the estimate is based on. */
  sample: number;
  /** A few of those searches with their price, for the explanation. */
  examples: Array<{ keyword: string; cpc: number }>;
  on: string;
};

/** Estimates are rechecked every 90 days, like keyword prices. */
export const ESTIMATE_DAYS = 90;
/** Searches read per estimate: about $0.07 of Labs data. */
const ESTIMATE_ROWS = 500;

/**
 * Google Ads accepts keywords of up to 80 characters and 10 words, without
 * symbols. Searches outside that are left out rather than rewritten.
 */
export function priceable(query: string): boolean {
  const q = query.trim();
  return (
    q.length > 0 &&
    q.length <= 80 &&
    q.split(/\s+/).length <= 10 &&
    /^[\p{L}\p{N}\s'.&-]+$/u.test(q)
  );
}

/** The site's chosen country, or the Competitors tab's country when none is chosen. */
export async function cpcLocation(siteId: number): Promise<number | null> {
  const row = await first<{ cpc_location: number | null; location: number | null }>(
    `SELECT s.cpc_location, m.location FROM sites s
       LEFT JOIN matrix_settings m ON m.site_id = s.id WHERE s.id = ?`,
    [siteId],
  );
  const loc = row?.cpc_location ?? row?.location ?? null;
  return loc === null ? null : Number(loc);
}

export async function setCpcLocation(
  plan: PlanId,
  siteId: number,
  location: unknown,
  report: StoredGapReport | null,
): Promise<void> {
  if (!planFor(plan).limits.autoCpc)
    throw new CpcError("Automatic cost per click comes with every paid plan.");
  const code = Number(location);
  if (!COUNTRIES.some((c) => c.code === code)) throw new CpcError("Choose a country.");
  await exec("UPDATE sites SET cpc_location = ? WHERE id = ?", [code, siteId]);
  if (report && report.site.id === siteId) {
    await queueKeywords(siteId, code, report);
    // Ask for the prices straight away rather than at the next hourly run.
    const dfs = await import("./dataforseo.server");
    if (dfs.dfsConfigured())
      void dfs.requestVolumes().catch((error) => console.error("Price request failed:", error));
  }
  void ensureEstimate(siteId, code).catch(() => undefined);
}

/** Keywords checked on Google each week for an AI answer (Ndumiso, 7 December 2026). */
export const MAX_SERP_KEYWORDS = 20;

/** The report's non brand keywords with the most missed clicks that Google Ads can price. */
export function topKeywords(report: StoredGapReport, limit = MAX_CPC_KEYWORDS): string[] {
  const a = analyse(report.rows, report.settings);
  return a.nonBranded.underperforming
    .filter((r) => priceable(r.query))
    .slice(0, limit)
    .map((r) => r.query.trim().toLowerCase().slice(0, 120));
}

/** Replaces a site's queued keywords with the ones its report needs priced. */
export async function queueKeywords(
  siteId: number,
  location: number,
  report: StoredGapReport,
  /** More searches to price: the top clicked searches, for sales by channel. */
  extra: string[] = [],
): Promise<number> {
  const wanted = [...topKeywords(report), ...extra.filter(priceable)];
  await exec("DELETE FROM cpc_keywords WHERE site_id = ?", [siteId]);
  for (const keyword of new Set(wanted))
    await exec("INSERT IGNORE INTO cpc_keywords (site_id, keyword, location) VALUES (?, ?, ?)", [
      siteId,
      keyword,
      location,
    ]);
  return wanted.length;
}

/** Hourly, before the volume request: keeps every paid site's queue in step with its latest report. */
export async function queueAll(): Promise<void> {
  const { latestGapReport } = await import("./reports.server");
  const list = await rows<{ site_id: number; user_id: number; plan: string }>(
    `SELECT s.id AS site_id, u.id AS user_id, u.plan FROM sites s JOIN users u ON u.id = s.user_id
      WHERE u.plan IN ('starter', 'pro', 'agency', 'enterprise')`,
  );
  for (const s of list) {
    if (!planFor(s.plan).limits.autoCpc) continue;
    const siteId = Number(s.site_id);
    const location = await cpcLocation(siteId);
    if (location === null) continue;
    const report = await latestGapReport(Number(s.user_id), siteId);
    if (report) {
      // Sales by channel prices the top 100 clicked searches too, so search can
      // be costed as ads; shared and kept 90 days, so each is paid for rarely.
      const extra = planFor(s.plan).limits.salesByChannel
        ? (await (await import("./sales.server")).clickedQueries(siteId, 100).catch(() => [])).map(
            (q) => q.query,
          )
        : [];
      await queueKeywords(siteId, location, report, extra);
      // What Google shows on the top keywords (AI Overview, snippet, ads), weekly and shared.
      await requestGapSerps(Number(s.user_id), planFor(s.plan).id, siteId, location, report).catch(
        (error) => {
          if (!(error instanceof Error && error.constructor.name === "DfsError"))
            console.error("Visibility Gap search check failed:", error);
        },
      );
    }
    await ensureEstimate(siteId, location).catch((error) => {
      if (!(error instanceof Error && error.constructor.name === "DfsError"))
        console.error("Cost per click estimate failed:", error);
    });
  }
  // Sites that moved to Free stop asking for prices.
  await exec(
    `DELETE c FROM cpc_keywords c JOIN sites s ON s.id = c.site_id JOIN users u ON u.id = s.user_id
      WHERE u.plan NOT IN ('starter', 'pro', 'agency', 'enterprise')`,
  );
}

/** Known prices for a report's keywords in the site's country. */
export async function cpcMap(report: StoredGapReport, plan: PlanId): Promise<CpcMap | undefined> {
  if (!planFor(plan).limits.autoCpc) return undefined;
  const location = await cpcLocation(report.site.id);
  if (location === null) return undefined;
  // Only the top keywords by missed clicks are priced, even when other prices are stored.
  const keywords = topKeywords(report);
  const map: CpcMap = {};
  for (let i = 0; i < keywords.length; i += 500) {
    const chunk = keywords.slice(i, i + 500);
    const found = await rows<{ keyword: string; cpc: number | null }>(
      `SELECT keyword, cpc FROM dfs_volume WHERE location = ? AND cpc IS NOT NULL AND keyword IN (${chunk
        .map(() => "?")
        .join(",")})`,
      [location, ...chunk],
    );
    for (const f of found) if (Number(f.cpc) > 0) map[f.keyword] = Number(f.cpc);
  }
  const estimate = await cpcEstimate(report.site.id, location);
  if (estimate?.cpc) map[ESTIMATE_KEY] = estimate.cpc;
  return map;
}

export async function cpcEstimate(siteId: number, location: number): Promise<CpcEstimate | null> {
  const row = await first<{
    cpc: number | null;
    sample: number;
    examples: string | null;
    fetched_at: Date | string;
  }>(
    "SELECT cpc, sample, examples, fetched_at FROM cpc_estimates WHERE site_id = ? AND location = ?",
    [siteId, location],
  );
  if (!row) return null;
  let examples: CpcEstimate["examples"] = [];
  try {
    examples = row.examples ? (JSON.parse(row.examples) as CpcEstimate["examples"]) : [];
  } catch {
    examples = [];
  }
  return {
    cpc: row.cpc === null ? null : Number(row.cpc),
    sample: Number(row.sample),
    examples,
    on: new Date(row.fetched_at).toISOString().slice(0, 10),
  };
}

/**
 * Works out a site's typical cost per click in a country from the searches it
 * ranks for (top 20) that advertisers bid on, leaving out brand searches.
 */
export async function estimateCpc(
  site: { id: number; url: string; brandTerms: string; userId: number; plan: PlanId },
  location: number,
  f: typeof fetch = fetch,
): Promise<CpcEstimate> {
  const dfs = await import("./dataforseo.server");
  const { monthlyBudget } = await import("./matrix.server");
  const host = site.url
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0]!;
  const brand = [
    host.split(".")[0]!,
    ...site.brandTerms
      .split(/[,\n]/)
      .map((t) => t.trim())
      .filter(Boolean),
  ];
  const ranked = await dfs.rankedKeywords(
    site.userId,
    monthlyBudget(site.plan),
    host,
    location,
    ESTIMATE_ROWS,
    f,
  );
  const priced = ranked.filter((k) => (k.cpc ?? 0) > 0 && !isBranded(k.keyword, brand));
  const cpc = typicalCpc(priced);
  const examples = [...priced]
    .sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0))
    .slice(0, 5)
    .map((k) => ({ keyword: k.keyword, cpc: Math.round((k.cpc ?? 0) * 100) / 100 }));
  await exec(
    `INSERT INTO cpc_estimates (site_id, location, cpc, sample, examples, fetched_at)
     VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE cpc = VALUES(cpc), sample = VALUES(sample), examples = VALUES(examples), fetched_at = VALUES(fetched_at)`,
    [site.id, location, cpc, priced.length, JSON.stringify(examples)],
  );
  return { cpc, sample: priced.length, examples, on: new Date().toISOString().slice(0, 10) };
}

const estimating = new Set<number>();

/** Starts an estimate in the background when the site has none for its country (or it is old). */
export async function ensureEstimate(siteId: number, location: number): Promise<void> {
  if (estimating.has(siteId)) return;
  const dfs = await import("./dataforseo.server");
  if (!dfs.dfsConfigured()) return;
  const fresh = await first(
    `SELECT 1 AS ok FROM cpc_estimates WHERE site_id = ? AND location = ?
       AND fetched_at > UTC_TIMESTAMP() - INTERVAL ? DAY`,
    [siteId, location, ESTIMATE_DAYS],
  );
  if (fresh) return;
  const site = await first<{
    id: number;
    url: string;
    brand_terms: string | null;
    user_id: number;
    plan: string;
  }>(
    `SELECT s.id, s.url, s.brand_terms, s.user_id, u.plan FROM sites s JOIN users u ON u.id = s.user_id
      WHERE s.id = ?`,
    [siteId],
  );
  if (!site) return;
  const plan = planFor(site.plan).id;
  if (!planFor(plan).limits.autoCpc) return;
  estimating.add(siteId);
  try {
    await estimateCpc(
      {
        id: Number(site.id),
        url: site.url,
        brandTerms: site.brand_terms ?? "",
        userId: Number(site.user_id),
        plan,
      },
      location,
    );
  } finally {
    estimating.delete(siteId);
  }
}

/** The price each top keyword had at the check before the current one, when it differs. */
export async function cpcBefore(
  report: StoredGapReport,
  plan: PlanId,
): Promise<Record<string, { cpc: number; on: string }> | undefined> {
  if (!planFor(plan).limits.autoCpc) return undefined;
  const location = await cpcLocation(report.site.id);
  const keywords = topKeywords(report);
  if (location === null || !keywords.length) return undefined;
  const found = await rows<{
    keyword: string;
    cpc: number | null;
    fetched_on: Date | string;
    now: number | null;
  }>(
    `SELECT h.keyword, h.cpc, h.fetched_on, v.cpc AS now FROM dfs_volume_history h
       JOIN dfs_volume v ON v.keyword = h.keyword AND v.location = h.location
      WHERE h.location = ? AND h.fetched_on < DATE(v.fetched_at)
        AND h.keyword IN (${keywords.map(() => "?").join(",")})
      ORDER BY h.fetched_on DESC`,
    [location, ...keywords],
  );
  const out: Record<string, { cpc: number; on: string }> = {};
  for (const f of found) {
    if (f.keyword in out || f.cpc === null) continue;
    if (Number(f.cpc) === Number(f.now)) {
      out[f.keyword] = { cpc: -1, on: "" }; // unchanged: marks the keyword as seen
      continue;
    }
    out[f.keyword] = {
      cpc: Number(f.cpc),
      on: new Date(f.fetched_on).toISOString().slice(0, 10),
    };
  }
  for (const k of Object.keys(out)) if (out[k]!.cpc < 0) delete out[k];
  return out;
}

/** A report with its Google Ads prices attached, for server side summaries. */
export async function withCpcFor(report: StoredGapReport, plan: PlanId): Promise<StoredGapReport> {
  const cpcs = await cpcMap(report, plan);
  return cpcs ? { ...report, cpcs } : report;
}

export async function deviceFor(siteId: number): Promise<"mobile" | "desktop"> {
  const row = await first<{ device: string }>(
    "SELECT device FROM matrix_settings WHERE site_id = ?",
    [siteId],
  );
  return row?.device === "desktop" ? "desktop" : "mobile";
}

/** Queues the weekly search check for the report's top 20 keywords (about $0.06 a week a site). */
export async function requestGapSerps(
  userId: number,
  plan: PlanId,
  siteId: number,
  location: number,
  report: StoredGapReport,
  f: typeof fetch = fetch,
): Promise<number> {
  const dfs = await import("./dataforseo.server");
  if (!dfs.dfsConfigured()) return 0;
  const { monthlyBudget } = await import("./matrix.server");
  return dfs.requestSerps(
    userId,
    monthlyBudget(plan),
    topKeywords(report, MAX_SERP_KEYWORDS),
    location,
    await deviceFor(siteId),
    f,
  );
}

/**
 * What Google showed for the report's top keywords at the last weekly check,
 * with where the site's blue link ranked, by lower case keyword.
 */
export async function gapSerpFeatures(
  report: StoredGapReport,
  plan: PlanId,
): Promise<SerpMap | undefined> {
  if (!planFor(plan).limits.autoCpc) return undefined;
  const location = await cpcLocation(report.site.id);
  if (location === null) return undefined;
  const keywords = topKeywords(report, MAX_SERP_KEYWORDS);
  if (!keywords.length) return undefined;
  const list = await rows<{ keyword: string; features: string; items: string | null }>(
    `SELECT keyword, features, items FROM dfs_serp
      WHERE location = ? AND device = ? AND features IS NOT NULL
        AND fetched_at > UTC_TIMESTAMP() - INTERVAL 30 DAY
        AND keyword IN (${keywords.map(() => "?").join(",")})
      ORDER BY id DESC`,
    [location, await deviceFor(report.site.id), ...keywords],
  );
  const { sameSite } = await import("../visibility-gap");
  const out: SerpMap = {};
  for (const r of list) {
    const k = r.keyword.toLowerCase();
    if (out[k]) continue;
    try {
      const features = JSON.parse(r.features) as SerpFeatures;
      let siteRank: number | null = null;
      try {
        const items = JSON.parse(r.items ?? "[]") as Array<{ rank?: number; domain?: string }>;
        const mine = items.find((i) => i.domain && sameSite(i.domain, report.site.url));
        siteRank = typeof mine?.rank === "number" ? mine.rank : null;
      } catch {
        // No organic list: no rank.
      }
      out[k] = { ...features, siteRank };
    } catch {
      // Skip a broken row.
    }
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * When Google was last checked for the report's top keywords, however long ago,
 * and how many were checked in the last week. For the admin only.
 */
export async function lastGapCheck(
  report: StoredGapReport,
  plan: PlanId,
): Promise<LastCheck | undefined> {
  if (!planFor(plan).limits.autoCpc) return undefined;
  const location = await cpcLocation(report.site.id);
  const keywords = topKeywords(report, MAX_SERP_KEYWORDS);
  if (location === null || !keywords.length) return undefined;
  const list = await rows<{ at: Date | string; recent: number }>(
    `SELECT MAX(fetched_at) AS at, MAX(fetched_at) > UTC_TIMESTAMP() - INTERVAL 8 DAY AS recent
       FROM dfs_serp WHERE location = ? AND device = ? AND keyword IN (${keywords.map(() => "?").join(",")})
      GROUP BY keyword`,
    [location, await deviceFor(report.site.id), ...keywords],
  );
  const times = list.map((r) => new Date(r.at).getTime());
  return {
    at: times.length ? new Date(Math.max(...times)).toISOString() : null,
    recent: list.filter((r) => Number(r.recent)).length,
    of: keywords.length,
  };
}

export async function cpcState(report: StoredGapReport | null, plan: PlanId): Promise<CpcState> {
  const available = planFor(plan).limits.autoCpc;
  if (!available || !report) return { available, location: null, waiting: 0 };
  const location = await cpcLocation(report.site.id);
  if (location === null) {
    const { mainCountry } = await import("./gsc-archive.server");
    return { available, location, waiting: 0, suggested: await mainCountry(report.site.id) };
  }
  // Queued keywords with no price row yet; a price of zero means Google Ads has none.
  const row = await first<{ n: number }>(
    `SELECT COUNT(*) AS n FROM cpc_keywords c
       LEFT JOIN dfs_volume v ON v.keyword = c.keyword AND v.location = c.location
      WHERE c.site_id = ? AND c.location = ? AND v.keyword IS NULL`,
    [report.site.id, location],
  );
  const estimate = await cpcEstimate(report.site.id, location);
  if (!estimate) void ensureEstimate(report.site.id, location).catch(() => undefined);
  return { available, location, waiting: Number(row?.n ?? 0), estimate };
}
