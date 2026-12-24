import { Link, createFileRoute } from "@tanstack/react-router";
import {
  BarChart3,
  Check,
  ChevronLeft,
  DollarSign,
  Globe,
  ListChecks,
  MessageSquarePlus,
  Upload,
} from "lucide-react";
import { FeedbackDialog } from "../components/feedback/FeedbackDialog";
import { useEffect, useMemo, useState } from "react";
import logoAsset from "../assets/forgexd-logo-cropped.png";
import { trackActivity } from "../lib/activity-api";
import { AiGapPanel } from "../components/seo-intelligence/AiGapPanel";
import { GapReport } from "../components/seo-intelligence/GapReport";
import { AccountMenu } from "../components/seo-intelligence/AccountMenu";
import { BillingPanel } from "../components/seo-intelligence/BillingPanel";
import { SalesPanel } from "../components/seo-intelligence/SalesPanel";
import { OverviewCards } from "../components/seo-intelligence/OverviewCards";
import { claimFreeAudit } from "../lib/page-checks-api";
import { PENDING_KEY } from "../lib/page-checks";
import { WorkPanel } from "../components/seo-intelligence/WorkPanel";
import { BingPanel } from "../components/seo-intelligence/BingPanel";
import { AllSitesPanel } from "../components/seo-intelligence/AllSitesPanel";
import { ContentGroupsPanel } from "../components/seo-intelligence/ContentGroupsPanel";
import { CannibalPanel } from "../components/seo-intelligence/CannibalPanel";
import { CtrPanel } from "../components/seo-intelligence/CtrPanel";
import { GeoCheckPanel } from "../components/seo-intelligence/GeoCheckPanel";
import { LiveSearchConsole } from "../components/seo-intelligence/LiveSearchConsole";
import { UploadPanel } from "../components/seo-intelligence/UploadPanel";
import { getAppSession, type AppSession } from "../lib/app-session";
import { usd } from "../lib/gap-format";
import { getGapReport } from "../lib/gap-report";
import { getBillingState, type BillingState } from "../lib/billing";
import { getCannibalState, type CannibalState } from "../lib/cannibal";
import { getCtrState, type CtrState } from "../lib/ctr";
import { getGeoState } from "../lib/geo";
import { getGscState, type GscState } from "../lib/gsc";
import { getSitesState, type SitesState } from "../lib/sites";
import { AiSearchPicture } from "../components/seo-intelligence/AiSearchPicture";
import { AiAnswersPanel } from "../components/seo-intelligence/AiAnswersPanel";
import { BacklinksPanel } from "../components/seo-intelligence/BacklinksPanel";
import { TabInsight } from "../components/seo-intelligence/TabInsight";
import { MentionsPanel, ReviewsPanel } from "../components/seo-intelligence/SocialListeningPanels";
import { getChangesState } from "../lib/changes-api";
import type { ChangesState } from "../lib/server/page-watch.server";
import { ChangesPanel } from "../components/seo-intelligence/ChangesPanel";
import { getAnalyticsState } from "../lib/analytics-api";
import type { AnalyticsState } from "../lib/server/analytics.server";
import { AnalyticsPanel } from "../components/seo-intelligence/AnalyticsPanel";
import { getConnectorState, type ConnectorState } from "../lib/connector-api";
import { AssistantsPanel } from "../components/seo-intelligence/AssistantsPanel";
import { getGapsState, type GapsState } from "../lib/gaps-api";
import { getAuditState } from "../lib/site-audit-api";
import { getClustersState, type ClustersState } from "../lib/clusters-api";
import { getMatrixState } from "../lib/matrix-api";
import { getTeamState, switchWorkspaceFn } from "../lib/team-api";
import { getBrandingState, type BrandingState } from "../lib/branding-api";
import { BrandingPanel } from "../components/seo-intelligence/BrandingPanel";
import { BrandingContext } from "../components/seo-intelligence/branding-context";
import type { TeamState } from "../lib/server/team.server";
import { TeamPanel } from "../components/seo-intelligence/TeamPanel";
import type { MatrixState } from "../lib/server/matrix.server";
import { MatrixPanel } from "../components/seo-intelligence/MatrixPanel";
import { ClustersPanel } from "../components/seo-intelligence/ClustersPanel";
import type { AuditState } from "../lib/server/site-audit.server";
import { SiteAuditPanel } from "../components/seo-intelligence/SiteAuditPanel";
import { GapsPanel } from "../components/seo-intelligence/GapsPanel";
import { OpportunitiesPanel } from "../components/seo-intelligence/OpportunitiesPanel";
import { ProgressPanel } from "../components/seo-intelligence/ProgressPanel";
import { UpdatesPanel } from "../components/seo-intelligence/UpdatesPanel";
import { getUpdatesTab } from "../lib/updates-api";
import { getThisWeek } from "../lib/actions-api";
import { ThisWeek } from "../components/seo-intelligence/ThisWeek";
import { PageProfileProvider } from "../components/seo-intelligence/PageProfile";
import { LeadRatesProvider } from "../components/seo-intelligence/Leads";
import { OwnerContext, PlanContext } from "../components/seo-intelligence/plan-context";
import { MonthlyReportPanel } from "../components/seo-intelligence/MonthlyReportPanel";
import type { ThisWeek as ThisWeekState } from "../lib/server/actions.server";
import type { UpdatesTabState } from "../lib/server/updates-tab.server";
import { getProgress } from "../lib/progress-api";
import type { ProgressState } from "../lib/server/progress.server";
import { SiteSummaryRow } from "../components/seo-intelligence/SiteSummaryRow";
import { FirstSteps } from "../components/seo-intelligence/FirstSteps";
import { getOpportunities, getSiteSummary, type OpportunitiesState } from "../lib/insights-api";
import type { SiteSummary } from "../lib/server/site-summary.server";
import { getBriefs, type BriefsState } from "../lib/brief-api";
import { SiteSwitcher } from "../components/seo-intelligence/SiteSwitcher";
import { planFor } from "../lib/plans";
import type { AppUser } from "../lib/server/accounts.server";
import type { GeoUsage, StoredGeoCheck } from "../lib/server/geo.server";
import type { StoredGapReport } from "../lib/server/reports.server";
import { analyse } from "../lib/visibility-gap";
import { Callout, ErrorMessage } from "../components/seo-intelligence/Patterns";

// The signed in area of ForgeXD SEO Intelligence. Private: noindex, never
// cached (see src/server.ts).
export const Route = createFileRoute("/app")({
  validateSearch: (search: Record<string, unknown>) => ({
    error: typeof search["error"] === "string" ? search["error"] : undefined,
    connected: typeof search["connected"] === "string" ? search["connected"] : undefined,
    billing: typeof search["billing"] === "string" ? search["billing"] : undefined,
  }),
  head: () => ({
    meta: [
      { title: "SEO Intelligence | ForgeXD" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  loader: async () => {
    const session = await getAppSession();
    if (session.status !== "signed-in") {
      return {
        session,
        report: null,
        geo: null,
        billing: null,
        gsc: null,
        ctr: null,
        cannibal: null,
        sites: null as SitesState | null,
        gaps: null as GapsState | null,
        audit: null as AuditState | null,
        clusters: null as ClustersState | null,
        matrix: null as MatrixState | null,
        team: null as TeamState | null,
        branding: null as BrandingState | null,
        changes: null as ChangesState | null,
        analytics: null as AnalyticsState | null,
        connector: null as ConnectorState | null,
        summary: null as SiteSummary | null,
        opps: null as OpportunitiesState | null,
        briefs: null as BriefsState | null,
        progress: null as ProgressState | null,
        updatesTab: null as UpdatesTabState | null,
        thisWeek: null as ThisWeekState | null,
      };
    }
    const [
      report,
      geo,
      billing,
      gsc,
      ctr,
      cannibal,
      sites,
      gaps,
      audit,
      clusters,
      matrix,
      team,
      branding,
      changes,
      analytics,
      connector,
      summary,
      opps,
      briefs,
      progress,
      updatesTab,
      thisWeek,
    ] = await Promise.all([
      getGapReport(),
      getGeoState(),
      getBillingState(),
      getGscState(),
      getCtrState(),
      getCannibalState(),
      getSitesState(),
      getGapsState(),
      getAuditState(),
      getClustersState(),
      getMatrixState({ data: { months: 3 } }),
      getTeamState(),
      getBrandingState(),
      getChangesState(),
      getAnalyticsState(),
      getConnectorState(),
      getSiteSummary(),
      getOpportunities(),
      getBriefs(),
      getProgress(),
      getUpdatesTab(),
      getThisWeek(),
    ]);
    return {
      session,
      report,
      geo,
      billing,
      gsc,
      ctr,
      cannibal,
      sites,
      gaps,
      audit,
      clusters,
      matrix,
      team,
      branding,
      changes,
      analytics,
      connector,
      summary,
      opps,
      briefs,
      progress,
      updatesTab,
      thisWeek,
    };
  },
  component: AppPage,
});

const ERRORS: Record<string, string> = {
  owner_only:
    "Only the account owner can do that. Search Console connections and billing stay with the owner.",
  unavailable: "Sign in is not available right now. Please try again shortly.",
  signin_required: "Please sign in first.",
  state: "That sign in link expired. Please try again.",
  cancelled: "Sign in was cancelled.",
  google: "Google could not complete the sign in. Please try again.",
  analytics_missing:
    "Google Analytics was not connected, because its box was not ticked on Google's screen. Click Connect Google Analytics again and tick it.",
  scope_missing:
    "Search Console was not connected, because its box was not ticked on Google's screen. Click Connect Search Console again and tick it.",
};

function AppPage() {
  const {
    session,
    report,
    geo,
    billing,
    gsc,
    ctr,
    cannibal,
    sites,
    gaps,
    audit,
    clusters,
    matrix,
    team,
    branding,
    changes,
    analytics,
    connector,
    summary,
    opps,
    briefs,
    progress,
    updatesTab,
    thisWeek,
  } = Route.useLoaderData() as {
    session: AppSession;
    report: StoredGapReport | null;
    geo: GeoState | null;
    billing: BillingState | null;
    gsc: GscState | null;
    ctr: CtrState | null;
    cannibal: CannibalState | null;
    sites: SitesState | null;
    gaps: GapsState | null;
    audit: AuditState | null;
    clusters: ClustersState | null;
    matrix: MatrixState | null;
    team: TeamState | null;
    branding: BrandingState | null;
    changes: ChangesState | null;
    analytics: AnalyticsState | null;
    connector: ConnectorState | null;
    summary: SiteSummary | null;
    opps: OpportunitiesState | null;
    briefs: BriefsState | null;
    progress: ProgressState | null;
    updatesTab: UpdatesTabState | null;
    thisWeek: ThisWeekState | null;
  };
  const { error, connected, billing: billingNotice } = Route.useSearch();
  if (session.status === "signed-in")
    return (
      <Dashboard
        user={session.user}
        report={report}
        geo={geo}
        billing={billing}
        billingNotice={billingNotice}
        gsc={gsc}
        ctr={ctr}
        cannibal={cannibal}
        sites={sites}
        gaps={gaps}
        audit={audit}
        clusters={clusters}
        matrix={matrix}
        team={team}
        branding={branding}
        changes={changes}
        analytics={analytics}
        connector={connector}
        summary={summary}
        opps={opps}
        briefs={briefs}
        progress={progress}
        updatesTab={updatesTab}
        thisWeek={thisWeek}
        analyticsNotice={
          connected === "analytics"
            ? "Google Analytics is connected. Choose the property for this site."
            : null
        }
        appError={error && ERRORS[error] ? ERRORS[error] : null}
        connectedNotice={
          connected === "search-console"
            ? "Search Console is connected. Choose your property to pull the last 90 days."
            : null
        }
      />
    );
  return <SignIn unavailable={session.status === "unavailable"} error={error} />;
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden>
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

function SignIn({ unavailable, error }: { unavailable: boolean; error: string | undefined }) {
  // Keep the tab someone was sent to (such as #work from Apply to work with us) through sign in.
  const [signInHref, setSignInHref] = useState("/app/auth/google");
  useEffect(() => {
    const tab = window.location.hash.slice(1);
    if (/^[a-z]{2,20}$/.test(tab)) setSignInHref(`/app/auth/google?tab=${tab}`);
  }, []);
  return (
    <main className="grid min-h-screen bg-background text-foreground lg:grid-cols-2">
      <section className="relative isolate flex flex-col justify-between overflow-hidden bg-brand-ink p-8 text-primary-foreground md:p-12 lg:p-16">
        {/* Background photo, darkened so the text stays readable. */}
        <img
          src="https://cms.forgexd.co.za/wp-content/uploads/2026/12/Diverse-Teamwork-Around-a-Laptop-1.webp"
          alt=""
          aria-hidden="true"
          className="absolute inset-0 -z-20 h-full w-full object-cover"
          fetchPriority="high"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-gradient-to-t from-brand-ink via-brand-ink/80 to-brand-ink/45"
        />
        <Link to="/" aria-label="ForgeXD home">
          <img src={logoAsset} alt="ForgeXD" width={160} height={67} className="h-12 w-auto" />
        </Link>
        <div className="my-16">
          <p className="t-label text-brand-orange">ForgeXD</p>
          <h1 className="t-page mt-4">SEO Intelligence</h1>
          <p className="mt-6 text-sm font-bold uppercase text-primary-foreground/80">
            UNDERSTAND. ANALYSE. OPTIMISE.
          </p>
          <p className="mt-6 text-lg leading-8 text-primary-foreground/72">
            Turn website content into actionable SEO insights. Identify weaknesses, uncover
            optimisation opportunities and prioritise improvements that matter.
          </p>
        </div>
        <p className="text-sm text-primary-foreground/55">© 2026 ForgeXD</p>
      </section>

      <section className="flex items-center justify-center p-8 md:p-12">
        <div className="w-full max-w-md">
          {unavailable ? (
            <>
              <h2 className="t-page">Sign in is unavailable</h2>
              <p className="mt-4 text-lg leading-8 text-muted-foreground">
                Sign in is not available right now. Please try again in a few minutes.
              </p>
            </>
          ) : (
            <>
              <h2 className="t-page">Sign in to SEO Intelligence</h2>
              <p className="mt-4 text-lg leading-8 text-muted-foreground">
                Use your Google account. It is the same account you use for Search Console, and a
                free account is created the first time you sign in.
              </p>
              {error && ERRORS[error] && (
                <ErrorMessage className="mt-6">{ERRORS[error]}</ErrorMessage>
              )}
              <a
                href={signInHref}
                className="mt-8 flex w-full items-center justify-center gap-3 border border-foreground/20 bg-white px-6 py-4 text-base font-semibold text-[#1f1f1f] transition-colors hover:bg-[#f2f2f2]"
              >
                <GoogleMark />
                Continue with Google
              </a>
              <p className="t-body mt-6 text-muted-foreground">
                Signing in only shares your name, email address and profile picture. Search Console
                access is asked for separately, only when you choose to connect it. By continuing
                you agree to our{" "}
                <Link to="/terms" className="underline underline-offset-4 hover:text-brand-orange">
                  terms
                </Link>{" "}
                and{" "}
                <Link
                  to="/privacy-policy"
                  className="underline underline-offset-4 hover:text-brand-orange"
                >
                  privacy policy
                </Link>
                .
              </p>
            </>
          )}
        </div>
      </section>
    </main>
  );
}

const KPIS = [
  {
    label: "Missed clicks",
    icon: BarChart3,
    hint: "Clicks your top five rankings should be earning",
  },
  {
    label: "Ad value",
    icon: DollarSign,
    hint: "What those missed clicks would cost in Google Ads",
  },
  {
    label: "Keywords to fix",
    icon: ListChecks,
    hint: "Underperforming keywords, biggest gap first",
  },
];

type GeoState = { latest: StoredGeoCheck | null; usage: GeoUsage };
type Tab =
  | "gap"
  | "geo"
  | "citation"
  | "gaps"
  | "audit"
  | "clusters"
  | "matrix"
  | "team"
  | "branding"
  | "assistants"
  | "ctr"
  | "changes"
  | "opportunities"
  | "progress"
  | "report"
  | "updates"
  | "analytics"
  | "aivisits"
  | "aianswers"
  | "aigap"
  | "backlinks"
  | "mentions"
  | "reviews"
  | "listening"
  | "landing"
  | "cannibal"
  | "groups"
  | "allsites"
  | "bing"
  | "work"
  | "sales"
  | "billing";

// Tools only. Plan and billing opens from the account menu.
// Grouped by the question a site owner asks (Ndumiso, 3 December 2026): six
// sections, each with its tools; Google updates stands alone; Overview opens first.
const GROUPS: Array<{ id: string; label: string; tabs: Tab[] }> = [
  {
    id: "overview",
    label: "Overview",
    tabs: ["progress", "report", "allsites", "work"],
  },
  {
    id: "rankings",
    label: "Rankings",
    tabs: ["gap", "opportunities", "landing", "matrix", "cannibal", "bing"],
  },
  { id: "updates", label: "Google updates", tabs: ["updates"] },
  { id: "content", label: "Content", tabs: ["groups", "ctr", "gaps", "clusters"] },
  // AI visibility gap (24 December 2026) sits beside GEO, which keeps its own purpose.
  { id: "ai", label: "AI search", tabs: ["geo", "aianswers", "aigap", "aivisits"] },
  { id: "social", label: "Social listening", tabs: ["mentions", "reviews", "listening"] },
  { id: "links", label: "Links", tabs: ["backlinks"] },
  // Its own tab (9 December 2026), between Links and Site health (Ndumiso's order).
  { id: "sales", label: "Sales by channel", tabs: ["sales"] },
  { id: "health", label: "Site health", tabs: ["audit", "changes"] },
];
const TOOL_TABS: Tab[] = GROUPS.flatMap((g) => g.tabs);
// Paid data tools Free does not see at all (the free plan, locked 4 December 2026).
// Tabs with "What this means for you" and "Ask about this" (5 December 2026).
const INSIGHT_TABS: Tab[] = [
  "progress",
  "gap",
  "opportunities",
  "landing",
  "matrix",
  "cannibal",
  "updates",
  "ctr",
  "aianswers",
  "aivisits",
  "mentions",
  "reviews",
  "listening",
  "backlinks",
  "audit",
  "changes",
];
const FREE_HIDDEN: Tab[] = [
  "aivisits",
  "aianswers",
  "aigap",
  "backlinks",
  "mentions",
  "reviews",
  "listening",
];
const TAB_LABEL: Partial<Record<Tab, string>> = {};

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "gap", label: "Visibility Gap" },
  { id: "opportunities", label: "Opportunities" },
  { id: "progress", label: "Progress" },
  { id: "report", label: "Reports" },
  { id: "updates", label: "Google updates" },
  { id: "ctr", label: "CTR Optimization" },
  { id: "changes", label: "Changes" },
  { id: "cannibal", label: "Cannibalisation" },
  { id: "groups", label: "Content groups" },
  { id: "allsites", label: "All sites" },
  { id: "bing", label: "Bing" },
  { id: "work", label: "Work with ForgeXD" },
  { id: "sales", label: "Sales by channel" },
  { id: "geo", label: "GEO" },
  { id: "gaps", label: "Content calendar" },
  { id: "mentions", label: "Mentions" },
  { id: "reviews", label: "Reviews" },
  { id: "listening", label: "Listening log" },
  { id: "audit", label: "Site audit" },
  { id: "clusters", label: "Clusters" },
  { id: "matrix", label: "Competitors" },
  { id: "aianswers", label: "AI answers" },
  { id: "aigap", label: "AI visibility gap" },
  { id: "backlinks", label: "Backlinks" },
  { id: "aivisits", label: "AI visits" },
  { id: "landing", label: "Landing pages" },
];
for (const t of TABS) TAB_LABEL[t.id] = t.label;

function Dashboard({
  user,
  report,
  geo,
  billing,
  billingNotice,
  gsc,
  ctr,
  cannibal,
  sites,
  gaps,
  audit,
  clusters,
  matrix,
  team,
  branding,
  changes,
  analytics,
  connector,
  summary,
  opps,
  briefs,
  progress,
  updatesTab,
  thisWeek,
  analyticsNotice,
  appError,
  connectedNotice,
}: {
  user: AppUser;
  report: StoredGapReport | null;
  geo: GeoState | null;
  billing: BillingState | null;
  billingNotice: string | undefined;
  gsc: GscState | null;
  ctr: CtrState | null;
  cannibal: CannibalState | null;
  sites: SitesState | null;
  gaps: GapsState | null;
  audit: AuditState | null;
  clusters: ClustersState | null;
  matrix: MatrixState | null;
  team: TeamState | null;
  branding: BrandingState | null;
  changes: ChangesState | null;
  analytics: AnalyticsState | null;
  connector: ConnectorState | null;
  summary: SiteSummary | null;
  opps: OpportunitiesState | null;
  briefs: BriefsState | null;
  progress: ProgressState | null;
  updatesTab: UpdatesTabState | null;
  thisWeek: ThisWeekState | null;
  analyticsNotice: string | null;
  appError: string | null;
  connectedNotice: string | null;
}) {
  const plan = planFor(user.plan);
  // A free on-page audit run before signing up comes into the account (9 December 2026).
  useEffect(() => {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(PENDING_KEY);
    } catch {
      return;
    }
    if (!raw) return;
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    void claimFreeAudit({ data: (parsed ?? {}) as Record<string, unknown> })
      .then((r) => {
        try {
          localStorage.removeItem(PENDING_KEY);
        } catch {
          // Nothing to clear.
        }
        // A new account's first site was just added from the audit: load it.
        if (r.saved && r.addedSite) window.location.reload();
      })
      .catch(() => undefined);
  }, []);
  const activeSiteUrl = sites?.sites.find((s) => s.id === sites.activeId)?.url ?? null;
  const [tab, setTab] = useState<Tab>(() => {
    if (billingNotice) return "billing";
    const hash = typeof window !== "undefined" ? window.location.hash.slice(1) : "";
    if (hash === "citation") return "geo";
    if (hash === "calendar") return "gaps";
    // The Google Analytics connection lives in the account menu; Google's sign in returns here.
    if (hash === "analytics") return analytics?.open ? "analytics" : "progress";
    if ((hash === "aivisits" || hash === "landing") && !analytics?.open) return "progress";
    if (FREE_HIDDEN.includes(hash as Tab) && user.plan === "free") return "progress";
    if (hash === "assistants") return connector ? "assistants" : "progress";
    if (hash === "bing") return "bing";
    return (TOOL_TABS as string[]).includes(hash) || hash === "billing"
      ? (hash as Tab)
      : "progress";
  });
  const toolTabs = (g: (typeof GROUPS)[number]) =>
    g.tabs.filter(
      (t) =>
        ((t !== "aivisits" && t !== "landing") || analytics?.open) &&
        // All sites shows once there is more than one site to compare.
        (t !== "allsites" || (sites?.sites.length ?? 0) >= 2) &&
        // Only the account owner is offered expert work.
        (t !== "work" || user.role === "owner") &&
        // AI search on Free is the GEO page check only.
        !(FREE_HIDDEN.includes(t) && plan.id === "free"),
    );
  const group = GROUPS.find((g) => g.tabs.includes(tab)) ?? null;
  // The tool last open in each section, so going back to a section returns to it.
  const [lastIn, setLastIn] = useState<Record<string, Tab>>({});
  // Arriving on /app#tool (a link from the website or back from sign in): scroll to that tool,
  // past the welcome and first steps, so people land where they were sent.
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (!hash || hash !== tab || tab === "progress") return;
    const timer = window.setTimeout(
      () =>
        document
          .getElementById("app-sections")
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      300,
    );
    return () => window.clearTimeout(timer);
    // Only on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Links to /app#tool from inside the app change only the hash: follow them too.
  useEffect(() => {
    const onHash = () => {
      const hash = window.location.hash.slice(1);
      if (hash === "citation") setTab("geo");
      else if (hash === "calendar") setTab("gaps");
      else if (
        (TOOL_TABS as string[]).includes(hash) &&
        ((hash !== "aivisits" && hash !== "landing") || analytics?.open) &&
        !(FREE_HIDDEN.includes(hash as Tab) && user.plan === "free")
      )
        setTab(hash as Tab);
      else if (hash === "analytics" && analytics?.open) setTab("analytics");
      else if (hash === "billing" || hash === "bing" || (hash === "assistants" && connector))
        setTab(hash as Tab);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [analytics?.open, connector, user.plan]);
  // How the account uses the app, for the owner's admin: the device on each
  // visit and the tabs opened. Never blocks or breaks the app.
  useEffect(() => {
    trackActivity({
      data: {
        tab,
        w: window.innerWidth,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        lang: navigator.language,
      },
    }).catch(() => undefined);
  }, [tab]);
  const [geoPage, setGeoPage] = useState<string | null>(null);
  function openTab(next: Tab) {
    setTab(next);
    const g = GROUPS.find((x) => x.tabs.includes(next));
    if (g) setLastIn((m) => ({ ...m, [g.id]: next }));
    window.history.replaceState(null, "", next === "progress" ? "/app" : `/app#${next}`);
  }
  // Show a billing notice once, then drop it from the address so a refresh
  // does not repeat it.
  useEffect(() => {
    if (billingNotice) window.history.replaceState(null, "", "/app#billing");
    else if (analyticsNotice) window.history.replaceState(null, "", "/app#analytics");
    else if (connectedNotice) window.history.replaceState(null, "", "/app#gap");
    else if (appError) window.history.replaceState(null, "", "/app");
  }, [billingNotice, appError, connectedNotice, analyticsNotice]);
  const [uploading, setUploading] = useState(false);
  const [rewriteKeyword, setRewriteKeyword] = useState<string | null>(null);
  const analysis = useMemo(
    () =>
      report
        ? analyse(report.rows, report.settings, report.cpcs, report.serp, {
            siteUrl: report.site.url,
          })
        : null,
    [report],
  );
  const kpiValues = analysis
    ? [
        analysis.missedClicksPerMonth.toLocaleString("en-US"),
        analysis.hasCpc ? usd(analysis.adValuePerMonth) : "Add CPC",
        analysis.nonBranded.underperforming.length.toLocaleString("en-US"),
      ]
    : ["0", "0", "0"];
  const firstName = user.name?.split(" ")[0] ?? "there";
  return (
    <BrandingContext.Provider value={branding?.branding ?? null}>
      <PlanContext.Provider value={plan.id}>
        <OwnerContext.Provider value={user.role === "owner"}>
          <PageProfileProvider>
            <LeadRatesProvider>
              <main className="min-h-screen bg-background text-foreground print:bg-white">
                <header className="border-b border-foreground/10 bg-brand-ink text-primary-foreground print:hidden">
                  <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-6 px-5 py-4 md:px-10">
                    <Link
                      to="/app"
                      search={{ error: undefined, connected: undefined, billing: undefined }}
                      className="flex items-center gap-4"
                    >
                      <img
                        src={logoAsset}
                        alt="ForgeXD"
                        width={120}
                        height={50}
                        className="h-8 w-auto"
                      />
                      <span className="hidden border-l border-primary-foreground/25 pl-4 font-display text-lg sm:inline">
                        SEO Intelligence
                      </span>
                    </Link>
                    <div className="flex items-center gap-4">
                      {/* Feedback and suggestions, always one tap away and never in the way. */}
                      <FeedbackDialog
                        tool="seo-intelligence"
                        area={TAB_LABEL[tab] ?? tab}
                        signedInEmail={user.email}
                      >
                        <button
                          type="button"
                          className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary-foreground/80 transition-colors hover:text-brand-orange"
                        >
                          <MessageSquarePlus size={18} aria-hidden />
                          <span className="hidden sm:inline">Feedback</span>
                          <span className="sr-only sm:hidden">Send feedback</span>
                        </button>
                      </FeedbackDialog>
                      <button
                        type="button"
                        onClick={() => user.role === "owner" && openTab("billing")}
                        className="t-label border border-brand-orange px-3 py-1 text-brand-orange transition-colors hover:bg-brand-orange hover:text-primary-foreground"
                      >
                        {plan.name}
                      </button>
                      <AccountMenu
                        name={user.name}
                        email={user.email}
                        avatarUrl={user.avatarUrl}
                        planName={plan.name}
                        onBilling={user.role === "owner" ? () => openTab("billing") : null}
                        onTeam={team?.available ? () => openTab("team") : null}
                        onBranding={branding?.available ? () => openTab("branding") : null}
                        onAssistants={connector ? () => openTab("assistants") : null}
                        onAnalytics={analytics?.open ? () => openTab("analytics") : null}
                        onBing={user.role === "client" ? null : () => openTab("bing")}
                        workspaces={user.workspaces}
                        activeOwnerId={user.workspace?.ownerId ?? null}
                        onSwitch={async (ownerId) => {
                          const r = await switchWorkspaceFn({ data: { ownerId } });
                          if (r.ok) window.location.assign("/app");
                        }}
                      />
                    </div>
                  </div>
                </header>

                <div className="mx-auto max-w-[1400px] px-5 py-10 md:px-10 md:py-14 print:max-w-none print:p-0">
                  <div className="print:hidden">
                    <p className="t-label text-brand-orange">Dashboard</p>
                    <h1 className="t-page mt-3">Welcome, {firstName}</h1>
                  </div>
                  {sites && <SiteSwitcher state={sites} onUpgrade={() => openTab("billing")} />}
                  {summary && (
                    <FirstSteps
                      steps={summary.checklist}
                      onOpen={(t) => openTab(t)}
                      connected={connectedNotice ? "gsc" : analyticsNotice ? "analytics" : null}
                    />
                  )}
                  {summary && <SiteSummaryRow summary={summary} onOpen={(t) => openTab(t)} />}
                  <nav id="app-sections" aria-label="Sections" className="mt-10 print:hidden">
                    <div
                      role="tablist"
                      aria-label="Sections"
                      className="flex flex-wrap gap-x-7 gap-y-1 border-b border-foreground/15"
                    >
                      {GROUPS.filter((g) => toolTabs(g).length > 0).map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          role="tab"
                          aria-selected={group?.id === g.id}
                          onClick={() => openTab(lastIn[g.id] ?? toolTabs(g)[0]!)}
                          className={`-mb-px border-b-2 pb-3 text-base font-semibold transition-colors ${
                            group?.id === g.id
                              ? "border-brand-orange text-foreground"
                              : "border-transparent text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {g.label}
                        </button>
                      ))}
                    </div>
                    {group && toolTabs(group).length > 1 && (
                      <div role="tablist" aria-label="Tools" className="mt-4 flex flex-wrap gap-2">
                        {toolTabs(group).map((id) => (
                          <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={tab === id}
                            onClick={() => openTab(id)}
                            className={`border px-3.5 py-1.5 text-sm font-semibold transition-colors ${
                              tab === id
                                ? "border-foreground bg-foreground text-background"
                                : "border-foreground/20 text-muted-foreground hover:border-foreground/50 hover:text-foreground"
                            }`}
                          >
                            {TAB_LABEL[id]}
                          </button>
                        ))}
                      </div>
                    )}
                  </nav>
                  {INSIGHT_TABS.includes(tab) && plan.id !== "free" && <TabInsight tab={tab} />}
                  {tab === "matrix" && matrix && (
                    <MatrixPanel
                      key={matrix.siteUrl ?? "none"}
                      state={matrix}
                      onUpgrade={() => openTab("billing")}
                    />
                  )}
                  {tab === "analytics" && analytics?.open && (
                    <AnalyticsPanel state={analytics} notice={analyticsNotice} view="settings" />
                  )}
                  {tab === "groups" && <ContentGroupsPanel onConnect={() => openTab("gap")} />}
                  {tab === "allsites" && <AllSitesPanel onOpen={(t) => openTab(t as Tab)} />}
                  {tab === "bing" && <BingPanel />}
                  {tab === "work" && user.role === "owner" && <WorkPanel />}
                  {tab === "sales" && (
                    <SalesPanel
                      onUpgrade={() => openTab("billing")}
                      onConnect={() => openTab("landing")}
                    />
                  )}
                  {tab === "backlinks" && plan.id !== "free" && (
                    <BacklinksPanel onUpgrade={() => openTab("billing")} />
                  )}
                  {tab === "aianswers" && plan.id !== "free" && (
                    <AiAnswersPanel onUpgrade={() => openTab("billing")} />
                  )}
                  {tab === "aigap" && plan.id !== "free" && (
                    <AiGapPanel onUpgrade={() => openTab("billing")} />
                  )}
                  {tab === "aivisits" && analytics?.open && (
                    <AnalyticsPanel
                      state={analytics}
                      notice={null}
                      view="ai"
                      onSettings={() => openTab("analytics")}
                    />
                  )}
                  {tab === "landing" && analytics?.open && (
                    <AnalyticsPanel
                      state={analytics}
                      notice={null}
                      view="landing"
                      onSettings={() => openTab("analytics")}
                    />
                  )}
                  {tab === "opportunities" && opps && (
                    <OpportunitiesPanel
                      state={opps}
                      briefs={briefs}
                      onUpgrade={() => openTab("billing")}
                      onConnect={() => openTab("gap")}
                      onAssistants={connector ? () => openTab("assistants") : null}
                    />
                  )}
                  {tab === "updates" && updatesTab && (
                    <UpdatesPanel
                      state={updatesTab}
                      onUpgrade={() => openTab("billing")}
                      onConnect={() => openTab("gap")}
                    />
                  )}
                  {tab === "progress" && <OverviewCards onOpen={(t) => openTab(t)} />}
                  {tab === "progress" && thisWeek && (
                    <ThisWeek
                      state={thisWeek}
                      onOpen={(t) => openTab(t)}
                      onRewrite={(keyword) => {
                        setRewriteKeyword(keyword);
                        openTab("ctr");
                      }}
                    />
                  )}
                  {tab === "progress" && progress && (
                    <ProgressPanel
                      state={progress}
                      onUpgrade={() => openTab("billing")}
                      onConnect={() => openTab("gap")}
                    />
                  )}
                  {tab === "report" && (
                    <MonthlyReportPanel
                      onUpgrade={() => openTab("billing")}
                      onConnect={() => openTab("gap")}
                    />
                  )}
                  {tab === "changes" && changes && (
                    <ChangesPanel state={changes} onUpgrade={() => openTab("billing")} />
                  )}
                  {tab === "clusters" && clusters && (
                    <ClustersPanel
                      key={clusters.siteUrl ?? "none"}
                      state={clusters}
                      onUpgrade={() => openTab("billing")}
                      onOpenAudit={() => openTab("audit")}
                    />
                  )}
                  {tab === "audit" && audit && (
                    <SiteAuditPanel
                      key={audit.siteUrl ?? "none"}
                      state={audit}
                      onUpgrade={() => openTab("billing")}
                    />
                  )}
                  {tab === "gaps" && gaps && (
                    <GapsPanel
                      key={gaps.siteUrl ?? "none"}
                      state={gaps}
                      onUpgrade={() => openTab("billing")}
                    />
                  )}
                  {tab === "listening" && gaps && plan.id !== "free" && (
                    <GapsPanel
                      key={`listening-${gaps.siteUrl ?? "none"}`}
                      state={gaps}
                      mode="listening"
                      onUpgrade={() => openTab("billing")}
                    />
                  )}
                  {tab === "mentions" && plan.id !== "free" && (
                    <MentionsPanel onUpgrade={() => openTab("billing")} />
                  )}
                  {tab === "reviews" && plan.id !== "free" && (
                    <ReviewsPanel onUpgrade={() => openTab("billing")} />
                  )}
                  {(tab === "geo" || tab === "citation") && geo && (
                    <>
                      <AiSearchPicture
                        onCheck={(url) => {
                          setGeoPage(url);
                          requestAnimationFrame(() =>
                            document
                              .getElementById("geo-page-check")
                              ?.scrollIntoView({ behavior: "smooth", block: "start" }),
                          );
                        }}
                      />
                      <GeoCheckPanel
                        latest={geo.latest}
                        usage={geo.usage}
                        onUpgrade={() => openTab("billing")}
                        pageToCheck={geoPage}
                      />
                    </>
                  )}
                  {tab === "ctr" && ctr && (
                    <CtrPanel
                      state={ctr}
                      initialKeyword={rewriteKeyword}
                      candidates={(analysis?.nonBranded.underperforming ?? [])
                        .filter((row) => row.aiAnswer !== "seen")
                        .map((row) => ({
                          query: row.query,
                          position: row.position,
                          ctr: row.ctr,
                          expectedCtr: row.expectedCtr,
                          impressions: row.impressions,
                          missedPerMonth: Math.round(
                            row.missedClicks / (report?.settings.months || 1),
                          ),
                        }))}
                      onUpgrade={() => openTab("billing")}
                      onConnect={() => openTab("gap")}
                    />
                  )}

                  {tab === "cannibal" && cannibal && (
                    <CannibalPanel
                      state={cannibal}
                      onUpgrade={() => openTab("billing")}
                      onConnect={() => openTab("gap")}
                    />
                  )}

                  {user.workspace && (
                    <Callout
                      kind="note"
                      className="mt-6 print:hidden"
                      title={`You are working in ${user.workspace.ownerName}'s account`}
                    >
                      As{" "}
                      {user.role === "client" ? "a client, with view only access" : "a team member"}
                      . Switch accounts from your profile menu.
                    </Callout>
                  )}
                  {(tab === "billing" ||
                    tab === "team" ||
                    tab === "branding" ||
                    tab === "assistants") && (
                    <button
                      type="button"
                      onClick={() => openTab("gap")}
                      className="mt-8 inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"
                    >
                      <ChevronLeft size={16} /> Back to your tools
                    </button>
                  )}
                  {tab === "team" && team && <TeamPanel state={team} />}
                  {tab === "assistants" && connector && (
                    <AssistantsPanel state={connector} onUpgrade={() => openTab("billing")} />
                  )}
                  {tab === "branding" && branding && (
                    <BrandingPanel state={branding} onUpgrade={() => openTab("billing")} />
                  )}
                  {tab === "billing" && billing && (
                    <BillingPanel plan={user.plan} billing={billing} notice={billingNotice} />
                  )}
                  {tab === "gap" && (
                    <>
                      <section
                        aria-label="Key numbers"
                        className={`mt-10 grid gap-px border border-foreground/15 bg-foreground/15 print:hidden ${plan.id === "free" ? "md:grid-cols-2" : "md:grid-cols-3"}`}
                      >
                        {KPIS.map(({ label, icon: Icon, hint }, index) =>
                          // Ad value needs paid cost per click data, so Free does not show it.
                          plan.id === "free" && label === "Ad value" ? null : (
                            <div key={label} className="bg-card p-7">
                              <p className="t-label flex items-center gap-2 text-muted-foreground">
                                <Icon size={15} className="text-brand-orange" /> {label}
                              </p>
                              <p
                                className={`t-number mt-4 ${analysis ? "" : "text-foreground/30"}`}
                              >
                                {kpiValues[index]}
                              </p>
                              <p className="t-body mt-2 text-muted-foreground">{hint}</p>
                            </div>
                          ),
                        )}
                      </section>

                      <div
                        className={`mt-10 grid gap-6 print:hidden ${plan.id === "free" ? "lg:grid-cols-[1.4fr_1fr]" : ""}`}
                      >
                        <section className="border border-foreground/15 bg-card p-8 md:p-10">
                          <p className="t-label flex items-center gap-2 text-brand-orange">
                            <Globe size={15} /> Search Console data
                          </p>
                          {appError && <ErrorMessage className="mt-4">{appError}</ErrorMessage>}
                          {gsc?.available && !uploading ? (
                            <LiveSearchConsole
                              state={gsc}
                              siteUrl={report?.site.url ?? null}
                              notice={connectedNotice}
                              onUpload={() => setUploading(true)}
                            />
                          ) : report && !uploading ? (
                            <>
                              <h2 className="t-page mt-4">{report.site.url}</h2>
                              <p className="mt-4 text-lg leading-8 text-muted-foreground">
                                Your report uses the export you uploaded. Upload a fresh one
                                whenever you want new numbers.
                                {plan.limits.historyMonths === "latest" &&
                                  " A new upload replaces this report on the Free plan."}
                              </p>
                              <button
                                type="button"
                                onClick={() => setUploading(true)}
                                className="mt-8 inline-flex items-center gap-3 bg-brand-orange px-6 py-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember"
                              >
                                <Upload size={17} /> Upload a new export
                              </button>
                            </>
                          ) : (
                            <>
                              <h2 className="t-page mt-4">
                                {report
                                  ? "Upload a new export"
                                  : "Your first report starts with a Search Console export"}
                              </h2>
                              <ol className="mt-6 space-y-3 text-lg leading-8 text-muted-foreground">
                                <li>
                                  1. In Search Console, open Performance and choose the last 3
                                  months.
                                </li>
                                <li>2. Click Export at the top right, then Download CSV.</li>
                                <li>
                                  3. Upload the zip file here. Queries.csv from inside it works too.
                                </li>
                              </ol>
                              <UploadPanel
                                {...(report
                                  ? {
                                      siteUrl: report.site.url,
                                      brandTerms: report.settings.brandTerms.join(", "),
                                      cpc: report.settings.cpc,
                                    }
                                  : activeSiteUrl
                                    ? { siteUrl: activeSiteUrl }
                                    : {})}
                                {...(report || gsc?.available
                                  ? { onCancel: () => setUploading(false) }
                                  : {})}
                              />
                              {!gsc?.available && (
                                <p className="t-body mt-6 border-t border-foreground/10 pt-5 text-muted-foreground">
                                  Want this without exports? Starter connects straight to Search
                                  Console and updates every week.{" "}
                                  <button
                                    type="button"
                                    onClick={() => openTab("billing")}
                                    className="font-semibold text-brand-orange hover:text-brand-ember"
                                  >
                                    See Starter
                                  </button>
                                </p>
                              )}
                            </>
                          )}
                        </section>

                        {/* Paid plans see their plan in Plan and billing; here it is only an upgrade prompt. */}
                        {plan.id === "free" && (
                          <section className="self-start border border-foreground/15 bg-card p-8 md:p-10">
                            <p className="t-label text-brand-orange">Your plan</p>
                            <h2 className="t-page mt-4">
                              {plan.name}
                              <span className="ml-3 text-base font-normal text-muted-foreground">
                                {plan.job}
                              </span>
                            </h2>
                            <ul className="mt-6 space-y-3 text-base">
                              {[
                                `${plan.limits.sites} site${plan.limits.sites === 1 ? "" : "s"}`,
                                "Visibility Gap from CSV uploads, no limit",
                                plan.limits.geoChecksPerMonth === "full"
                                  ? "Unlimited GEO page checks"
                                  : `${plan.limits.geoChecksPerMonth} GEO page checks a month`,
                                user.searchConsoleConnected
                                  ? "Search Console connected"
                                  : plan.limits.liveSearchConsole
                                    ? "Live Search Console connection available"
                                    : "Live Search Console connection on Starter and above",
                              ].map((item) => (
                                <li key={item} className="flex items-start gap-3">
                                  <Check size={18} className="mt-0.5 shrink-0 text-brand-orange" />
                                  {item}
                                </li>
                              ))}
                            </ul>{" "}
                            <button
                              type="button"
                              onClick={() => openTab("billing")}
                              className="mt-8 inline-flex items-center border border-foreground/25 px-5 py-3 text-sm font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange"
                            >
                              {plan.id === "free"
                                ? "Compare plans and upgrade"
                                : "Plan and billing"}
                            </button>
                          </section>
                        )}
                      </div>

                      {report && analysis && (
                        <GapReport
                          report={report}
                          analysis={analysis}
                          canExport={plan.limits.exports}
                          canPdf={plan.limits.gapPdf}
                          keepsHistory={plan.limits.historyMonths !== "latest"}
                          onUpgrade={() => openTab("billing")}
                          {...(ctr?.available && ctr.connected
                            ? {
                                onRewrite: (keyword: string) => {
                                  setRewriteKeyword(keyword);
                                  openTab("ctr");
                                },
                              }
                            : {})}
                        />
                      )}
                    </>
                  )}
                  {/* The same form, at the end of every tool, for people who finish reading there. */}
                  <div className="mt-16 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-foreground/10 pt-6 text-sm text-muted-foreground print:hidden">
                    <span>Missing something, or is something not working?</span>
                    <FeedbackDialog
                      tool="seo-intelligence"
                      area={TAB_LABEL[tab] ?? tab}
                      signedInEmail={user.email}
                    >
                      <button
                        type="button"
                        className="inline-flex min-h-11 items-center gap-2 font-semibold text-foreground underline-offset-4 hover:text-brand-orange hover:underline"
                      >
                        <MessageSquarePlus size={16} aria-hidden /> Tell us
                      </button>
                    </FeedbackDialog>
                  </div>
                </div>
              </main>
            </LeadRatesProvider>
          </PageProfileProvider>
        </OwnerContext.Provider>
      </PlanContext.Provider>
    </BrandingContext.Provider>
  );
}
