// The site summary row on the dashboard and the Opportunities tab's state:
// Site Health, Visibility, Search Console clicks and keywords, and AI
// assistant visits, each with its change, plus the Search Console trends
// lists. Built only from data the tool already stores. Server only.
import { exec, first, rows } from "./db.server";
import { activeSiteId } from "./sites.server";
import { planFor, type PlanId } from "../plans";
import { matrixVisibility, siteHealth, visibilityPct, type Trends } from "../seo-insights";
import type { AuditResult } from "../site-audit";
import type { OpportunitiesState } from "../insights-api";

type User = { id: number; email: string; plan: PlanId; role: string; personId?: number };

export type Metric = {
  value: number;
  before: number | null;
  unit: "%" | "";
  /** Oldest first, for the small trend line under the number (only where history is real). */
  trend?: number[];
} | null;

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
  /** First steps for a new account, in order; empty when there is no site. */
  checklist: ChecklistStep[];
};

export type ChecklistStep = {
  id: "gsc" | "analytics" | "audit" | "ctr" | "competitors" | "connector";
  label: string;
  why: string;
  done: boolean;
  /** Where the step is done: a tab of the app. */
  tab: "gap" | "audit" | "ctr" | "matrix" | "analytics" | "assistants" | null;
  /** Or an address that starts it straight away (Google's connect screen). */
  href?: string | null;
  /** The button's words, when "Start" would be vague. */
  action?: string;
};

async function checklistFor(user: User, siteId: number | null): Promise<ChecklistStep[]> {
  const limits = planFor(user.plan).limits;
  const site = siteId
    ? await first<{ gsc_property: string | null; ga4_property: string | null }>(
        "SELECT gsc_property, ga4_property FROM sites WHERE id = ?",
        [siteId],
      )
    : null;
  const has = async (sql: string, params: unknown[]) => Boolean(await first(sql, params));
  const { isConnected } = await import("./search-console.server");
  const ga4 = await import("./analytics.server");
  const scConnected = await isConnected(user.id).catch(() => false);
  // Connected to Google but no property picked yet: that happens on the tab, not on Google.
  const steps: ChecklistStep[] = [
    {
      id: "gsc",
      label: "Connect Google Search Console",
      why: scConnected
        ? "Connected. Pick the Search Console property for this site to load your real clicks and positions."
        : "Your real clicks, positions and missed clicks, updated every week. It also adds your site.",
      done: Boolean(site?.gsc_property),
      tab: scConnected ? "gap" : null,
      href: scConnected ? null : "/app/auth/google?connect=search-console",
      action: scConnected ? "Pick the property" : "Connect",
    },
  ];
  if (ga4.analyticsOpen(user.email, user.plan)) {
    const gaConnected = await ga4.analyticsConnected(user.id).catch(() => false);
    steps.push({
      id: "analytics",
      label: "Connect Google Analytics",
      why: gaConnected
        ? "Connected. Pick the Analytics property for this site."
        : "Which pages bring leads, and visits from AI assistants like ChatGPT.",
      done: Boolean(site?.ga4_property),
      tab: gaConnected ? "analytics" : null,
      href: gaConnected ? null : "/app/auth/google?connect=analytics",
      action: gaConnected ? "Pick the property" : "Connect",
    });
  }
  steps.push(
    {
      id: "audit",
      label: "Run your first site audit",
      why: "Finds broken pages and missing titles, and gives you a Site Health score.",
      done: siteId
        ? await has("SELECT 1 AS ok FROM site_crawls WHERE site_id = ? AND status = 'done'", [
            siteId,
          ])
        : false,
      tab: "audit",
      action: "Run it",
    },
    {
      id: "ctr",
      label: "Rewrite your first title",
      why: "Fix the keyword missing the most clicks and measure the result after 28 days.",
      done: siteId ? await has("SELECT 1 AS ok FROM ctr_tests WHERE site_id = ?", [siteId]) : false,
      tab: "ctr",
    },
  );
  if (limits.competitorKeywords > 0)
    steps.push({
      id: "competitors",
      label: "Add your competitors",
      why: "See who holds the searches you want, and your visibility against theirs.",
      done: siteId
        ? await has(
            "SELECT 1 AS ok FROM matrix_settings WHERE site_id = ? AND competitors <> '[]' AND competitors <> ''",
            [siteId],
          )
        : false,
      tab: "matrix",
    });
  // Same rule as connectorAllowed in mcp-auth.server.ts.
  if (user.plan !== "free" && user.role !== "client" && user.personId)
    steps.push({
      id: "connector",
      label: "Add the ForgeXD MCP Connector",
      why: "Ask Claude about your SEO in plain words and get answers from your own data.",
      done: await has("SELECT 1 AS ok FROM mcp_tokens WHERE person_id = ?", [user.personId]),
      tab: "assistants",
    });
  return steps;
}

/**
 * Site Health of the last eight finished audits, oldest first. Each score is
 * worked out once from its audit and kept on the crawl row.
 */
export async function healthTrend(siteId: number): Promise<number[]> {
  const list = await rows<{ id: number; health_score: number | string | null }>(
    `SELECT id, health_score FROM site_crawls
      WHERE site_id = ? AND status = 'done' AND result IS NOT NULL ORDER BY id DESC LIMIT 8`,
    [siteId],
  );
  const out: number[] = [];
  for (const r of list) {
    if (r.health_score !== null && r.health_score !== undefined) {
      out.push(Number(r.health_score));
      continue;
    }
    const row = await first<{ result: string | null }>(
      "SELECT result FROM site_crawls WHERE id = ?",
      [r.id],
    );
    try {
      const score = siteHealth(JSON.parse(row?.result ?? "null") as AuditResult).score;
      await exec("UPDATE site_crawls SET health_score = ? WHERE id = ?", [score, r.id]);
      out.push(score);
    } catch {
      // An unreadable old result is left out of the line.
    }
  }
  return out.reverse();
}

export async function healthFor(siteId: number): Promise<SiteSummary["health"]> {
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
    checklist: await checklistFor(user, siteId).catch(() => []),
  };
  if (!siteId) return out;
  if (available.audit || limits.crawlsPerMonth > 0) {
    out.health = await healthFor(siteId);
    if (out.health) {
      const trend = await healthTrend(siteId).catch(() => []);
      if (trend.length >= 3) out.health.trend = trend;
    }
  }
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
    // Whole weeks of clicks from Search Console: the last 12, for the trend line.
    const weeks = (trends.weekly ?? []).slice(-12).map((w) => w.clicks);
    out.clicks = {
      value: trends.now.clicks,
      before: trends.before.clicks,
      unit: "",
      ...(weeks.length >= 4 ? { trend: weeks } : {}),
    };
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
    // Free refreshes automatically once a month, with no manual update.
    canRefresh:
      user.plan !== "free" &&
      (!stored ||
        // Pulls from before 1 December 2026 lack ranking pages, link ideas and the indexing list.
        !stored.trends.inspect ||
        // Pulls from before 2 December 2026 lack the ranking page per keyword for missed leads.
        !stored.trends.landing ||
        // Pulls from before 3 December 2026 lack weekly clicks and brand searches (Progress tab).
        !stored.trends.weekly ||
        Date.now() - new Date(stored.fetchedAt).getTime() >= 24 * 3_600_000),
  };
}
