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
      geoChecksPerMonth: 2,
      teamSeats: 1,
      historyMonths: "latest",
      liveSearchConsole: false,
      ctrOptimization: false,
      cannibalisation: false,
      siteAudit: false,
      clusterAudit: false,
      gapTracker: false,
      whiteLabel: false,
      exports: false,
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
      teamSeats: 1,
      historyMonths: 12,
      liveSearchConsole: true,
      ctrOptimization: true,
      cannibalisation: true,
      siteAudit: false,
      clusterAudit: false,
      gapTracker: false,
      whiteLabel: false,
      exports: true,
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
    },
  },
  agency: {
    id: "agency",
    name: "Agency",
    job: "Run it for clients",
    monthlyUsd: 179,
    yearlyUsd: 1790,
    limits: {
      sites: 15,
      geoChecksPerMonth: "full",
      crawlPagesPerCrawl: 500,
      crawlsPerMonth: 4,
      competitorKeywords: 1000,
      competitorKeywordsPerSite: 150,
      competitorsPerSite: 3,
      teamSeats: 3,
      clientSeats: 15,
      historyMonths: 16,
      liveSearchConsole: true,
      ctrOptimization: true,
      cannibalisation: true,
      siteAudit: true,
      clusterAudit: true,
      gapTracker: true,
      whiteLabel: true,
      exports: true,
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
      sites: 15,
      geoChecksPerMonth: "full",
      crawlPagesPerCrawl: 500,
      crawlsPerMonth: 4,
      competitorKeywords: 1000,
      competitorKeywordsPerSite: 150,
      competitorsPerSite: 3,
      teamSeats: 3,
      clientSeats: 15,
      historyMonths: 16,
      liveSearchConsole: true,
      ctrOptimization: true,
      cannibalisation: true,
      siteAudit: true,
      clusterAudit: true,
      gapTracker: true,
      whiteLabel: true,
      exports: true,
    },
  },
};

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
