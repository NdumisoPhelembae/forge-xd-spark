// Cannibalisation finder for SEO Intelligence (Starter and above, with
// Search Console connected). Pulls query and page pairs for the last 90
// days and keeps the latest result. Server only.
import { exec, first, rows as dbRows } from "./db.server";
import { activeSiteId } from "./sites.server";
import {
  CANNIBAL_DEFAULTS,
  contenders,
  countSwaps,
  findCannibalisation,
  judgeAll,
  mainQueries,
  searchesToCompare,
  VERDICT_ORDER,
  type CannibalGroup,
  type DailyRow,
  type PageRow,
} from "../cannibalisation";
import { planFor, type PlanId } from "../plans";
import { brandFromUrl, parseBrandTerms } from "../visibility-gap";
import { latestGapReport } from "./reports.server";
import { day, gsc, GscError, LAG_DAYS, liveSite, reportWindow } from "./search-console.server";

export const CANNIBAL_KIND = "cannibalisation";
const PAGE_SIZE = 25000;
const MAX_PAGES = 4;
const MAX_GROUPS = 1000;

export class CannibalError extends Error {}

export type CannibalResult = {
  createdAt: string;
  siteUrl: string;
  /** Every group, with its verdict, competing first. */
  groups: CannibalGroup[];
  /** Searches with more than one page, of any verdict. */
  total: number;
  /** Searches where the pages really compete. */
  competing: number;
  /** Searches whose Google results are still being fetched. */
  pending: number;
  /** False when no country is set, so Google's results cannot be compared. */
  country: boolean;
  minImpressions: number;
};

/**
 * Google result comparisons a month for the intent check: two searches per
 * flagged pair, standard queue only. About $0.003 each, so Starter's worst
 * case is $0.15 and Agency's $0.15 per site.
 */
export const SERP_CHECKS: Record<PlanId, number> = {
  free: 0,
  starter: 50,
  pro: 150,
  // 50 per site on Agency from 5 December 2026 (was 500): the free tests settle most first.
  agency: 50,
  enterprise: 50,
};
/** Stored Google results are reused for this many days. */
const SERP_REUSE_DAYS = 30;
const MAX_SWAP_QUERIES = 150;

/** Query and page pairs for the report window, up to 100,000 rows. */
async function pairs(userId: number, property: string, fetcher: typeof fetch): Promise<PageRow[]> {
  const out: PageRow[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await gsc(
      userId,
      `/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
      {
        ...reportWindow(),
        type: "web",
        dimensions: ["query", "page"],
        rowLimit: PAGE_SIZE,
        startRow: page * PAGE_SIZE,
      },
      fetcher,
    );
    const list = (result["rows"] ?? []) as Array<{
      keys?: string[];
      clicks?: number;
      impressions?: number;
      position?: number;
    }>;
    for (const r of list) {
      if (!r.keys?.[0] || !r.keys[1]) continue;
      out.push({
        query: r.keys[0],
        page: r.keys[1],
        clicks: Math.round(r.clicks ?? 0),
        impressions: Math.round(r.impressions ?? 0),
        position: Number(r.position ?? 0),
      });
    }
    if (list.length < PAGE_SIZE) break;
  }
  return out;
}

function escapeRe(q: string): string {
  return q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Daily query, page and position for the searches given, over the last 28 days. */
async function daily(
  userId: number,
  property: string,
  queries: string[],
  fetcher: typeof fetch,
): Promise<DailyRow[]> {
  const out: DailyRow[] = [];
  // Search Console takes a regular expression; keep each one well under its length limit.
  const batches: string[][] = [];
  let batch: string[] = [];
  let length = 0;
  for (const q of queries) {
    const part = escapeRe(q);
    if (batch.length && length + part.length > 3000) {
      batches.push(batch);
      batch = [];
      length = 0;
    }
    batch.push(part);
    length += part.length + 1;
  }
  if (batch.length) batches.push(batch);
  for (const b of batches) {
    const result = await gsc(
      userId,
      `/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
      {
        startDate: day(LAG_DAYS + 27),
        endDate: day(LAG_DAYS),
        type: "web",
        dimensions: ["date", "query", "page"],
        dimensionFilterGroups: [
          {
            filters: [
              { dimension: "query", operator: "includingRegex", expression: `^(${b.join("|")})$` },
            ],
          },
        ],
        rowLimit: PAGE_SIZE,
      },
      fetcher,
    );
    for (const r of (result["rows"] ?? []) as Array<{ keys?: string[]; position?: number }>) {
      if (!r.keys?.[0] || !r.keys[1] || !r.keys[2]) continue;
      out.push({
        date: r.keys[0],
        query: r.keys[1],
        page: r.keys[2],
        position: Number(r.position ?? 0),
      });
    }
  }
  return out;
}

/** Country and device for Google result checks: the site's chosen country, or none. */
async function serpTarget(
  siteId: number,
): Promise<{ location: number; device: "mobile" | "desktop" } | null> {
  const { cpcLocation } = await import("./gap-cpc.server");
  const location = await cpcLocation(siteId).catch(() => null);
  if (!location) return null;
  const m = await first<{ device: string }>(
    "SELECT device FROM matrix_settings WHERE site_id = ?",
    [siteId],
  );
  return { location, device: m?.device === "desktop" ? "desktop" : "mobile" };
}

/** Stored top results per search, newest first, within the reuse window. */
async function storedSerps(
  queries: string[],
  location: number,
  device: string,
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const list = [...new Set(queries.map((q) => q.toLowerCase()))];
  for (let i = 0; i < list.length; i += 500) {
    const part = list.slice(i, i + 500);
    const found = await dbRows<{ keyword: string; items: string }>(
      `SELECT keyword, items FROM dfs_serp WHERE location = ? AND device = ?
         AND fetched_at > UTC_TIMESTAMP() - INTERVAL ${SERP_REUSE_DAYS} DAY
         AND keyword IN (${part.map(() => "?").join(",")}) ORDER BY id DESC`,
      [location, device, ...part],
    );
    for (const r of found) {
      const k = r.keyword.toLowerCase();
      if (out.has(k)) continue;
      try {
        const items = JSON.parse(r.items) as Array<{ url?: string }>;
        if (items.length) out.set(k, items.map((x) => String(x.url ?? "")).filter(Boolean));
      } catch {
        // A broken row is skipped and fetched again later.
      }
    }
  }
  return out;
}

/**
 * The paid part of the intent check: queue Google results for the searches
 * still to compare, within the plan's monthly allowance, and label intents.
 * Failures here never stop the free tests.
 */
async function paidChecks(
  userId: number,
  plan: PlanId,
  siteId: number,
  groups: CannibalGroup[],
  fetcher: typeof fetch,
): Promise<void> {
  const dfs = await import("./dataforseo.server");
  if (!dfs.dfsConfigured() || !SERP_CHECKS[plan]) return;
  const { monthlyBudget } = await import("./matrix.server");
  const budget = monthlyBudget(plan);
  const target = await serpTarget(siteId);
  const wanted = searchesToCompare(groups);
  if (target && wanted.length) {
    const have = await storedSerps(wanted, target.location, target.device);
    const missing = wanted.filter((q) => !have.has(q));
    const { consume, refund } = await import("./usage.server");
    let limit = SERP_CHECKS[plan];
    if (plan === "agency" || plan === "enterprise") {
      const { usage } = await import("./addons.server");
      limit *= Math.max(1, (await usage(userId)).sites);
    }
    const allowed: string[] = [];
    for (const q of missing) {
      if (!(await consume(userId, "cannibal_serp", limit)).allowed) break;
      allowed.push(q);
    }
    if (allowed.length) {
      try {
        const queued = await dfs.requestSerps(
          userId,
          budget,
          allowed,
          target.location,
          target.device,
          fetcher,
        );
        for (let i = queued; i < allowed.length; i += 1) await refund(userId, "cannibal_serp");
      } catch (error) {
        for (const _ of allowed) await refund(userId, "cannibal_serp");
        console.warn("Cannibalisation result check not queued:", (error as Error).message);
      }
    }
  }
  // Intent labels for the searches being compared: a fraction of a cent per run.
  const labelled = [...new Set([...wanted, ...groups.map((g) => g.query.toLowerCase())])].slice(
    0,
    600,
  );
  if (!labelled.length) return;
  try {
    const intents = await dfs.searchIntents(userId, budget, labelled, fetcher);
    for (const g of groups) {
      const pair = contenders(g);
      const queries = [g.query, ...(pair ? pair.map((p) => p.mainQuery ?? g.query) : [])];
      const found: Record<string, string> = {};
      for (const q of queries) {
        const label = intents.get(q.toLowerCase());
        if (label) found[q.toLowerCase()] = label;
      }
      if (Object.keys(found).length) g.intents = found;
    }
  } catch (error) {
    console.warn("Search intent labels skipped:", (error as Error).message);
  }
}

export async function runCannibalisation(
  userId: number,
  plan: PlanId,
  fetcher: typeof fetch = fetch,
  siteId?: number | null,
): Promise<void> {
  if (!planFor(plan).limits.cannibalisation) {
    throw new CannibalError("The cannibalisation finder is on Starter and above.");
  }
  const site = await liveSite(userId, siteId);
  if (!site?.gsc_property) {
    throw new GscError("Connect Search Console and choose your property first.", "not_connected");
  }
  const report = await latestGapReport(userId, Number(site.id));
  const brandTerms =
    report && report.site.id === Number(site.id)
      ? report.settings.brandTerms
      : parseBrandTerms(brandFromUrl(site.url));
  const minImpressions = report?.settings.minImpressions ?? CANNIBAL_DEFAULTS.minImpressions;
  const rows = await pairs(userId, site.gsc_property, fetcher);
  const groups = findCannibalisation(rows, {
    brandTerms,
    minImpressions,
    minShare: CANNIBAL_DEFAULTS.minShare,
  }).slice(0, MAX_GROUPS);
  // Free tests first: each page's own main search, then how often Google swaps them.
  const mains = mainQueries(rows, brandTerms);
  for (const g of groups) for (const p of g.pages) p.mainQuery = mains.get(p.page) ?? g.query;
  const close = groups.filter((g) => contenders(g)).slice(0, MAX_SWAP_QUERIES);
  if (close.length) {
    try {
      const swaps = countSwaps(
        await daily(
          userId,
          site.gsc_property,
          close.map((g) => g.query),
          fetcher,
        ),
      );
      for (const g of close) g.swaps = swaps.get(g.query) ?? 0;
    } catch (error) {
      console.warn("Cannibalisation daily check skipped:", (error as Error).message);
    }
  }
  await paidChecks(userId, plan, Number(site.id), groups, fetcher);
  const target = await serpTarget(Number(site.id));
  const result = await exec(
    "INSERT INTO reports (user_id, site_id, kind, source, settings, data) VALUES (?, ?, ?, 'search_console', ?, ?)",
    [
      userId,
      site.id,
      CANNIBAL_KIND,
      JSON.stringify({
        minImpressions,
        total: groups.length,
        location: target?.location ?? null,
        device: target?.device ?? null,
      }),
      JSON.stringify(groups),
    ],
  );
  // Only the latest result is kept: it is rebuilt from Search Console each time.
  await exec("DELETE FROM reports WHERE site_id = ? AND kind = ? AND id <> ?", [
    site.id,
    CANNIBAL_KIND,
    Number(result.insertId),
  ]);
}

/** Groups on Watch whose Google results are queued and not back yet. */
async function waitingFor(
  groups: CannibalGroup[],
  location: number | null,
  device: string | null,
): Promise<number> {
  if (!location || !device) return 0;
  const watch = groups.filter((g) => g.verdict === "watch" && g.compared);
  if (!watch.length) return 0;
  const queued = new Set(
    (
      await dbRows<{ tag: string }>(
        "SELECT tag FROM dfs_tasks WHERE kind = 'serp' AND tag LIKE ? AND posted_at > UTC_TIMESTAMP() - INTERVAL 1 DAY",
        [`${location}|${device}|%`],
      )
    ).map((r) => r.tag.split("|").slice(2).join("|").toLowerCase()),
  );
  return watch.filter((g) => g.compared!.some((q) => queued.has(q.toLowerCase()))).length;
}

export async function latestCannibalisation(
  userId: number,
  siteId?: number | null,
): Promise<CannibalResult | null> {
  const site = siteId ?? (await activeSiteId(userId));
  if (!site) return null;
  const row = await first<{
    settings: unknown;
    data: string;
    created_at: Date | string;
    url: string;
  }>(
    `SELECT r.settings, r.data, r.created_at, s.url FROM reports r JOIN sites s ON s.id = r.site_id
      WHERE r.user_id = ? AND r.kind = ? AND r.site_id = ? ORDER BY r.id DESC LIMIT 1`,
    [userId, CANNIBAL_KIND, site],
  );
  if (!row) return null;
  const settings = (typeof row.settings === "string" ? JSON.parse(row.settings) : row.settings) as {
    minImpressions?: number;
    total?: number;
    location?: number | null;
    device?: string | null;
  };
  let groups: CannibalGroup[] = [];
  try {
    groups = JSON.parse(row.data) as CannibalGroup[];
  } catch {
    groups = [];
  }
  // Verdicts are worked out on read, so Google results that arrive after the run count straight away.
  const serps =
    settings.location && settings.device
      ? await storedSerps(searchesToCompare(groups), settings.location, settings.device)
      : new Map<string, string[]>();
  const judged = judgeAll(groups, serps).sort(
    (a, b) =>
      VERDICT_ORDER.indexOf(a.verdict!) - VERDICT_ORDER.indexOf(b.verdict!) ||
      b.splitImpressions - a.splitImpressions,
  );
  return {
    createdAt: new Date(row.created_at).toISOString(),
    siteUrl: row.url,
    groups: judged,
    competing: judged.filter((g) => g.verdict === "competing").length,
    // A result saved before intent was read has no country stored; that is not the user's to fix.
    country: Boolean(settings.location) || !groups.some((g) => g.pages.some((p) => p.mainQuery)),
    pending: await waitingFor(judged, settings.location ?? null, settings.device ?? null),
    total: Number(settings.total ?? groups.length),
    minImpressions: Number(settings.minImpressions ?? CANNIBAL_DEFAULTS.minImpressions),
  };
}
