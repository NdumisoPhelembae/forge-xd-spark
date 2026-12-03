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
      // Free (Ndumiso, 30 November 2026): live Search Console once a month, 2 CTR rewrites,
      // 1 GEO check, 1 GEO site scan and 1 site audit of 20 pages a month, PDF report.
      geoChecksPerMonth: 1,
      crawlPagesPerCrawl: 20,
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
      crawlPagesPerCrawl: 100,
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
      watchPages: 10,
    },
  },
  pro: {
    id: "pro",
    name: "Pro",
    job: "Build authority",
    monthlyUsd: 49,
    yearlyUsd: 490,
    limits: {
      sites: 3,
      geoChecksPerMonth: "full",
      crawlPagesPerCrawl: 500,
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
      watchPages: 25,
    },
  },
  agency: {
    id: "agency",
    name: "Agency",
    job: "Run it for clients",
    // $199 and 10 sites from 30 November 2026 (was $179 and 15 sites).
    monthlyUsd: 199,
    yearlyUsd: 1990,
    limits: {
      sites: 10,
      geoChecksPerMonth: "full",
      crawlPagesPerCrawl: 500,
      crawlsPerMonth: 4,
      competitorKeywords: 1000,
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
      crawlPagesPerCrawl: 500,
      crawlsPerMonth: 4,
      competitorKeywords: 1000,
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
  sites: { name: "Extra sites", unit: 5, noun: "sites", monthlyUsd: 49, yearlyUsd: 490 },
  keywords: {
    name: "Extra competitor keywords",
    unit: 500,
    noun: "competitor keywords",
    monthlyUsd: 15,
    yearlyUsd: 150,
  },
};

/** The most packs of each kind one account can hold. */
export const MAX_ADDON_PACKS = 10;

export const NO_ADDONS: Addons = { sites: 0, keywords: 0 };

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
    "1 site",
    "Visibility Gap from Search Console (1 live update a month) or CSV, with PDF",
    "Branded split, and missed clicks as ad spend at your own cost per click",
    "2 CTR Optimization rewrites a month",
    "1 GEO page check a month",
    "Site audit: 1 crawl a month of up to 20 pages",
    "A glimpse of how Google updates affected you",
    "Your Search Console history saved from the day you connect",
  ],
  starter: [
    "1 site",
    "Live Search Console connection, refreshed automatically every week",
    "Quick wins, pages losing clicks and rising searches",
    "Every Google update measured against your clicks",
    "Google Ads cost per click on your top 10 keywords to fix",
    "CTR Optimization log with 28 day check",
    "Cannibalisation finder",
    "Google Analytics: landing pages, leads and AI assistant visits",
    "10 content briefs a month",
    "Weekly change tracking on your top 10 pages",
    "20 GEO page checks a month",
    "Site audit: 2 crawls a month of up to 100 pages",
    "PDF and CSV export, every report kept",
  ],
  pro: [
    "Up to 3 sites",
    "Everything in Starter",
    "Client reports for 1, 3, 6 or 12 months: download, share by link or email",
    "Site audit: 500 pages per crawl, 4 crawls a month",
    "Cluster audit and unlimited GEO page checks",
    "Content gap tracker and calendar",
    "30 content briefs a month",
    "Change tracking on your top 25 pages per site",
    "Competitor Keyword Matrix: 50 keywords, in up to 3 countries, 12 months of history",
  ],
  agency: [
    "10 sites",
    "Everything in Pro, on every site",
    "1,000 competitor keywords, 3 competitors per site, up to 5 countries",
    "36 months of competitor history",
    "White label PDF reports",
    "100 content briefs a month",
    "3 team seats (you and 2 team members)",
    "Add 5 sites for $49 or 500 keywords for $15 a month",
  ],
  enterprise: [
    "More sites, keywords and seats than Agency",
    "Limits and terms set for your organisation",
    "Direct support from ForgeXD",
  ],
};
