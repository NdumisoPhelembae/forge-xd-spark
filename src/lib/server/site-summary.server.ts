// The site summary row on the dashboard and the Opportunities tab's state:
// Site Health, Visibility, Search Console clicks and keywords, and AI
// assistant visits, each with its change, plus the Search Console trends
// lists. Built only from data the tool already stores. Server only.
import { first } from "./db.server";
import { activeSiteId } from "./sites.server";
import { planFor, type PlanId } from "../plans";
import { matrixVisibility, siteHealth, visibilityPct, type Trends } from "../seo-insights";
import type { AuditResult } from "../site-audit";
import type { OpportunitiesState } from "../insights-api";

type User = { id: number; email: string; plan: PlanId; role: string };

export type Metric = { value: number; before: number | null; unit: "%" | "" } | null;

export type SiteSummary = {
  siteUrl: string | null;
  /** 0 to 100 from the latest site audit. null when no audit yet or not on the plan. */
  health: (Metric & { on: string }) | null;
  /** Visibility % on tracked competitor keywords (main country). */
  visibility: Metric;
  clicks: Metric;
  keywords: Metric;
  aiVisits: Metric;
  /** Which tab each card opens. */
  available: { audit: boolean; matrix: boolean; trends: boolean; analytics: boolean };
};

async function healthFor(siteId: number): Promise<SiteSummary["health"]> {
  const list = await first<{
    latest: string | null;
    previous: string | null;
    at: Date | string | null;
  }>(
    `SELECT
       (SELECT result FROM site_crawls WHERE site_id = ? AND status = 'done' AND result IS NOT NULL ORDER BY id DESC LIMIT 1) AS latest,
       (SELECT result FROM site_crawls WHERE site_id = ? AND status = 'done' AND result IS NOT NULL ORDER BY id DESC LIMIT 1 OFFSET 1) AS previous,
       (SELECT finished_at FROM site_crawls WHERE site_id = ? AND status = 'done' AND result IS NOT NULL ORDER BY id DESC LIMIT 1) AS at`,
    [siteId, siteId, siteId],
  );
  const parse = (v: string | null) => {
    try {
      return v ? (JSON.parse(v) as AuditResult) : null;
    } catch {
      return null;
    }
  };
  const latest = parse(list?.latest ?? null);
  if (!latest) return null;
  const previous = parse(list?.previous ?? null);
  return {
    value: siteHealth(latest).score,
    before: previous ? siteHealth(previous).score : null,
    unit: "%",
    on: new Date(list!.at ?? Date.now()).toISOString(),
  };
}

export async function siteSummary(user: User): Promise<SiteSummary> {
  const limits = planFor(user.plan).limits;
  const siteId = await activeSiteId(user.id);
  const site = siteId
    ? await first<{ url: string }>("SELECT url FROM sites WHERE id = ?", [siteId])
    : null;
  const { auditAvailable } = await import("./site-audit.server");
  const { matrixAvailable, matrixState } = await import("./matrix.server");
  const { trendsAvailable, latestTrends } = await import("./gsc-trends.server");
  const ga4 = await import("./analytics.server");
  const available = {
    audit: auditAvailable(user.plan),
    matrix: matrixAvailable(user.plan),
    trends: trendsAvailable(user.plan),
    analytics: ga4.analyticsOpen(user.email, user.plan),
  };
  const out: SiteSummary = {
    siteUrl: site?.url ?? null,
    health: null,
    visibility: null,
    clicks: null,
    keywords: null,
    aiVisits: null,
    available,
  };
  if (!siteId) return out;
  if (available.audit || limits.crawlsPerMonth > 0) out.health = await healthFor(siteId);
  if (available.matrix) {
    const state = await matrixState(user).catch(() => null);
    const vis = state ? matrixVisibility(state.rows, state.settings?.competitors ?? []) : null;
    if (vis && vis.you !== null) {
      const before = state!.rows.filter((r) => r.checkedOn && r.before);
      out.visibility = {
        value: vis.you,
        before: before.length ? visibilityPct(before.map((r) => r.before!.you)) : null,
        unit: "%",
      };
    }
  }
  const trends: Trends | null = (await latestTrends(siteId))?.trends ?? null;
  if (trends) {
    out.clicks = { value: trends.now.clicks, before: trends.before.clicks, unit: "" };
    out.keywords = { value: trends.now.keywords, before: trends.before.keywords, unit: "" };
  }
  if (available.analytics) {
    const state = await ga4.analyticsState(user, siteId).catch(() => null);
    const r = state?.report;
    if (r) out.aiVisits = { value: r.ai.sessions, before: r.ai.prevSessions, unit: "" };
  }
  return out;
}

/** The Opportunities tab: the latest trends, pulled on first visit. */
export async function opportunitiesFor(user: {
  id: number;
  plan: PlanId;
}): Promise<OpportunitiesState> {
  const { trendsAvailable, latestTrends, refreshTrends } = await import("./gsc-trends.server");
  const { liveSite } = await import("./search-console.server");
  const site = await liveSite(user.id);
  const available = trendsAvailable(user.plan);
  let stored = site ? await latestTrends(Number(site.id)) : null;
  // First visit: pull straight away rather than wait for the hourly job.
  if (available && site && !stored)
    stored = await refreshTrends(user.id, user.plan, Number(site.id)).catch(() => null);
  return {
    available,
    connected: Boolean(site),
    siteUrl: site?.url ?? null,
    stored,
    canRefresh:
      !stored ||
      // Pulls from before 1 December 2026 lack ranking pages, link ideas and the indexing list.
      !stored.trends.inspect ||
      Date.now() - new Date(stored.fetchedAt).getTime() >= 24 * 3_600_000,
  };
}
