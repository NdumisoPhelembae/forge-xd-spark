// Plans and their limits for ForgeXD SEO Intelligence. The source of truth is
// docs/seo-tool-build-guide.md, section 3.1. Safe to import on the client.

export type PlanId = "free" | "starter" | "pro" | "agency" | "enterprise";

export type PlanLimits = {
  sites: number;
  geoChecksPerMonth: number | "full";
  crawlPagesPerCrawl: number;
  crawlsPerMonth: number;
  competitorKeywords: number;
  competitorKeywordsPerSite: number;
  competitorsPerSite: number;
  teamSeats: number;
  clientSeats: number;
  historyMonths: number | "latest";
  liveSearchConsole: boolean;
  ctrOptimization: boolean;
  cannibalisation: boolean;
  siteAudit: boolean;
  clusterAudit: boolean;
  gapTracker: boolean;
  whiteLabel: boolean;
  exports: boolean;
  /** Live Search Console pulls a month; null means automatic weekly refreshes. */
  livePullsPerMonth: number | null;
  /** CTR Optimization rewrites a month; null means no monthly cap. */
  ctrPerMonth: number | null;
  /** GEO site scans a month; 0 means not included, null no monthly cap. */
  citationPerMonth: number | null;
  /** Visibility Gap report as a PDF (Free has this; CSV comes with exports). */
  gapPdf: boolean;
  /** Google Ads cost per click for the top Visibility Gap keywords, from search volume data. */
  autoCpc: boolean;
  /** Sales by channel: leads and revenue by channel, and search against ads in money. */
  salesByChannel: boolean;
  /** Pages per site checked weekly for changes (title, meta, H1, status, links, content). */
  watchPages: number;
};

export type Plan = {
  id: PlanId;
  name: string;
  job: string;
  monthlyUsd: number | null;
  yearlyUsd: number | null;
  limits: PlanLimits;
};

const NONE = {
  crawlPagesPerCrawl: 0,
  crawlsPerMonth: 0,
  competitorKeywords: 0,
  competitorKeywordsPerSite: 0,
  competitorsPerSite: 0,
  clientSeats: 0,
};

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: "free",
    name: "Free",
    job: "See the gap",
    monthlyUsd: 0,
    yearlyUsd: null,
    limits: {
      ...NONE,
      sites: 1,
      // Free (Ndumiso, 4 December 2026): Search Console refreshed automatically once a month,
      // Opportunities monthly, Google updates without the client report, the monthly report,
      // 2 CTR rewrites, 5 GEO page checks (3 until 5 December 2026) and 1 site audit of up to 100 pages a month (500 until 8 December 2026).
      // Nothing that costs paid data.
      geoChecksPerMonth: 5,
      crawlPagesPerCrawl: 100,
      crawlsPerMonth: 1,
      teamSeats: 1,
      historyMonths: "latest",
      liveSearchConsole: true,
      ctrOptimization: true,
      cannibalisation: false,
      siteAudit: true,
      clusterAudit: false,
      gapTracker: false,
      whiteLabel: false,
      exports: false,
      livePullsPerMonth: 1,
      ctrPerMonth: 2,
      citationPerMonth: 1,
      gapPdf: true,
      autoCpc: false,
      salesByChannel: false,
      watchPages: 0,
    },
  },
  starter: {
    id: "starter",
    name: "Starter",
    job: "Fix the gap",
    monthlyUsd: 19,
    yearlyUsd: 190,
    limits: {
      ...NONE,
      sites: 1,
      geoChecksPerMonth: 20,
      crawlPagesPerCrawl: 500,
      crawlsPerMonth: 2,
      teamSeats: 1,
      historyMonths: 12,
      liveSearchConsole: true,
      ctrOptimization: true,
      cannibalisation: true,
      siteAudit: true,
      clusterAudit: false,
      gapTracker: false,
      whiteLabel: false,
      exports: true,
      livePullsPerMonth: null,
      ctrPerMonth: null,
      citationPerMonth: 4,
      gapPdf: true,
      autoCpc: true,
      salesByChannel: false,
      watchPages: 10,
    },
  },
  pro: {
    id: "pro",
    name: "Pro",
    job: "Build authority",
    // $59 from 5 December 2026 (was $49), with AI credits and social listening.
    monthlyUsd: 59,
    yearlyUsd: 590,
    limits: {
      sites: 3,
      geoChecksPerMonth: "full",
      crawlPagesPerCrawl: 2_000,
      crawlsPerMonth: 4,
      competitorKeywords: 50,
      competitorKeywordsPerSite: 50,
      competitorsPerSite: 3,
      teamSeats: 1,
      clientSeats: 0,
      historyMonths: 12,
      liveSearchConsole: true,
      ctrOptimization: true,
      cannibalisation: true,
      siteAudit: true,
      clusterAudit: true,
      gapTracker: true,
      whiteLabel: false,
      exports: true,
      livePullsPerMonth: null,
      ctrPerMonth: null,
      citationPerMonth: null,
      gapPdf: true,
      autoCpc: true,
      salesByChannel: true,
      watchPages: 25,
    },
  },
  agency: {
    id: "agency",
    name: "Agency",
    job: "Run it for clients",
    // $225 from 5 December 2026 (was $199; $179 and 15 sites before 30 November).
    monthlyUsd: 225,
    yearlyUsd: 2250,
    limits: {
      sites: 10,
      geoChecksPerMonth: "full",
      crawlPagesPerCrawl: 5_000,
      crawlsPerMonth: 4,
      competitorKeywords: 500,
      competitorKeywordsPerSite: 150,
      competitorsPerSite: 3,
      teamSeats: 3,
      // Client view is paused until the client report is planned (30 November 2026).
      clientSeats: 0,
      historyMonths: 16,
      liveSearchConsole: true,
      ctrOptimization: true,
      cannibalisation: true,
      siteAudit: true,
      clusterAudit: true,
      gapTracker: true,
      whiteLabel: true,
      exports: true,
      livePullsPerMonth: null,
      ctrPerMonth: null,
      citationPerMonth: null,
      gapPdf: true,
      autoCpc: true,
      salesByChannel: true,
      watchPages: 25,
    },
  },
  enterprise: {
    id: "enterprise",
    name: "Enterprise",
    job: "Custom",
    monthlyUsd: null,
    yearlyUsd: null,
    // Set per contract; these defaults match Agency until a deal says otherwise.
    limits: {
      sites: 10,
      geoChecksPerMonth: "full",
      crawlPagesPerCrawl: 10_000,
      crawlsPerMonth: 4,
      competitorKeywords: 500,
      competitorKeywordsPerSite: 150,
      competitorsPerSite: 3,
      teamSeats: 3,
      // Client view is paused until the client report is planned (30 November 2026).
      clientSeats: 0,
      historyMonths: 16,
      liveSearchConsole: true,
      ctrOptimization: true,
      cannibalisation: true,
      siteAudit: true,
      clusterAudit: true,
      gapTracker: true,
      whiteLabel: true,
      exports: true,
      livePullsPerMonth: null,
      ctrPerMonth: null,
      citationPerMonth: null,
      gapPdf: true,
      autoCpc: true,
      salesByChannel: true,
      watchPages: 50,
    },
  },
};

/** Add-on packs (Agency): bought in packs on top of the plan, monthly or yearly like the plan. */
export type AddonId = "sites" | "keywords";
export type Addons = Record<AddonId, number>;

export const ADDONS: Record<
  AddonId,
  { name: string; unit: number; noun: string; monthlyUsd: number; yearlyUsd: number }
> = {
  // 3 sites for $49 from 5 December 2026 (was 5). Packs bought before keep their size.
  sites: { name: "Extra sites", unit: 3, noun: "sites", monthlyUsd: 49, yearlyUsd: 490 },
  keywords: {
    name: "Extra competitor keywords",
    // 250 for $25 from 5 December 2026 (was 500 for $15). Packs bought before keep their size.
    unit: 250,
    noun: "competitor keywords",
    monthlyUsd: 25,
    yearlyUsd: 250,
  },
};

/** The most packs of each kind one account can hold. */
export const MAX_ADDON_PACKS = 10;

export const NO_ADDONS: Addons = { sites: 0, keywords: 0 };

/** Pack sizes before 5 December 2026, kept for packs bought then (their prices have no size in the key). */
export const LEGACY_ADDON_UNIT: Record<AddonId, number> = { sites: 5, keywords: 500 };

/**
 * Sites with social listening switched on (Ndumiso, 5 December 2026): Pro on 1
 * site, Agency on 5, so the plan stays inside the spending rule.
 */
export function listeningSites(plan: PlanId): number {
  if (plan === "pro") return 1;
  if (plan === "agency" || plan === "enterprise") return 5;
  return 0;
}

export function addonsAllowed(plan: PlanId): boolean {
  return plan === "agency" || plan === "enterprise";
}

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === "string" && value in PLANS;
}

export function planFor(id: unknown): Plan {
  return isPlanId(id) ? PLANS[id] : PLANS.free;
}

/** Monthly GEO check allowance as a number (full plans have no monthly cap). */
export function geoAllowance(plan: Plan): number {
  return plan.limits.geoChecksPerMonth === "full"
    ? Number.POSITIVE_INFINITY
    : plan.limits.geoChecksPerMonth;
}

/** Plan features as shown to people, on the landing page and in /app. */
export const PLAN_FEATURES: Record<PlanId, string[]> = {
  free: [
    "1 site, with your Search Console connected",
    "Visibility Gap, refreshed automatically every month",
    "Quick wins, pages losing clicks and rising searches, monthly",
    "Every Google update measured against your clicks",
    "Bing clicks and positions next to Google",
    "Progress, This week and a monthly report as a PDF",
    "Google Analytics: landing pages and leads",
    "2 CTR Optimization rewrites a month, measured after 28 days",
    "5 GEO page checks a month",
    "Site audit: 1 crawl a month of up to 100 pages",
  ],
  starter: [
    "1 site",
    "Live Search Console connection, refreshed automatically every week",
    "Quick wins, pages losing clicks and rising searches",
    "Every Google update measured against your clicks",
    "Google Ads cost per click on your top 10 keywords to fix",
    "CTR Optimization log with 28 day check",
    "Cannibalisation finder that reads search intent",
    "Google Analytics: landing pages, leads and AI assistant visits",
    "10 content briefs a month",
    "Weekly change tracking on your top 10 pages",
    "20 GEO page checks a month",
    "AI answers: 10 questions tracked weekly on ChatGPT and Gemini",
    "Backlinks: sites linking, new and lost, and broken pages other sites link to",
    "Site audit: 2 crawls a month of up to 500 pages",
    "AI on every tab: what the data means and what to do first",
    "150 AI credits a month for questions, rewrites and write-ups, with top-ups",
    "PDF and CSV export, 12 months of report history",
  ],
  pro: [
    "Up to 3 sites",
    "Everything in Starter",
    "Client reports for 1, 3, 6 or 12 months: download, share by link or email",
    "Site audit: 2,000 pages per crawl, 4 crawls a month",
    "Sales by channel: the leads and revenue search, AI and ads bring in",
    "Cluster audit and unlimited GEO page checks",
    "400 AI credits a month",
    "AI answers: 25 questions weekly on ChatGPT, Gemini and Google AI Mode",
    "What AI knows about you: monthly check on ChatGPT, Claude and Gemini",
    "Competitor link gap and your most linked pages",
    "Social listening on 1 site: weekly brand, competitor and forum question tracking, logged for you",
    "Reviews from Google, Trustpilot, Tripadvisor, the App Store and Google Play",
    "Listening Log, gap shortlist and content calendar",
    "30 content briefs a month",
    "Change tracking on your top 25 pages per site",
    "Competitor Keyword Matrix: 50 keywords, in up to 3 countries, 12 months of history",
  ],
  agency: [
    "10 sites",
    "Everything in Pro, on every site",
    "Site audit: 5,000 pages per crawl, 4 crawls a month per site",
    "500 competitor keywords, 3 competitors per site, up to 5 countries",
    "AI answers: 30 questions per site, weekly",
    "Social listening on 5 sites of your choice",
    "1,500 AI credits a month, shared across your sites",
    "16 months of report history, 36 months of competitor history",
    "White label PDF reports",
    "100 content briefs a month",
    "3 team seats (you and 2 team members)",
    "Add 3 sites for $49 or 250 keywords for $25 a month",
  ],
  enterprise: [
    "More sites, keywords and seats than Agency",
    "Site audit: 10,000 pages per crawl",
    "Limits and terms set for your organisation",
    "Direct support from ForgeXD",
  ],
};
