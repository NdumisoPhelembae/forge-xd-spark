// Missed leads for a Visibility Gap report, from the site's latest Google
// Analytics report and the ranking page per keyword stored with the
// Search Console trends. Server only. Logic: src/lib/missed-leads.ts.
import { missedLeads, type MissedLeads } from "../missed-leads";
import { analyse } from "../visibility-gap";
import type { PlanId } from "../plans";
import { first } from "./db.server";
import type { StoredGapReport } from "./reports.server";

/** Missed leads for a report, or undefined when Analytics is not open or not set up for its site. */
export async function leadsFor(
  user: { id: number; email: string; plan: PlanId },
  report: StoredGapReport,
  f: typeof fetch = fetch,
): Promise<MissedLeads | undefined> {
  const analytics = await import("./analytics.server");
  if (!analytics.analyticsOpen(user.email, user.plan)) return undefined;
  const ga4 = await analytics.latestReportFor(report.site.id);
  if (!ga4) return undefined;
  if (ga4.organic.keySessions === undefined) {
    // Pulled before converting visits were read: fetch a fresh one in the
    // background, at most every 10 minutes, and say it is on its way.
    const recent = await first(
      "SELECT id FROM sites WHERE id = ? AND ga4_checked_at > UTC_TIMESTAMP() - INTERVAL 10 MINUTE",
      [report.site.id],
    );
    if (!recent)
      void analytics.pullReport(user.id, report.site.id, f).catch((error) => {
        console.error("Analytics refresh for missed leads failed:", error);
      });
    return { status: "updating", start: ga4.start, end: ga4.end };
  }
  const trends = await import("./gsc-trends.server");
  const stored = await trends.latestTrends(report.site.id).catch(() => null);
  if (
    stored &&
    !stored.trends.landing &&
    trends.trendsAvailable(user.plan) &&
    Date.now() - new Date(stored.fetchedAt).getTime() > 10 * 60_000
  )
    // Trends from before ranking pages were kept: refresh them so each keyword gets its page's rate.
    void trends.refreshTrends(user.id, user.plan, report.site.id).catch(() => undefined);
  const landing = stored?.trends.landing ?? {};
  const analysis = analyse(report.rows, report.settings, report.cpcs);
  const result = missedLeads(
    analysis.nonBranded.scored,
    report.settings.months || 1,
    {
      start: ga4.start,
      end: ga4.end,
      sessions: ga4.organic.sessions,
      keySessions: ga4.organic.keySessions,
      pages: ga4.organic.pages.map((p) => ({
        page: p.page,
        sessions: p.sessions,
        keySessions: p.keySessions ?? 0,
      })),
      propertyKeyEvents: ga4.propertyKeyEvents,
      keyEventNames: ga4.keyEventNames,
    },
    landing,
  );
  if (result.status !== "ok") return result;
  // Experimental: the range and its value. A failure here never hides the missed leads.
  try {
    const { worthRange } = await import("../lead-worth");
    const { siteLeadValue } = await import("./lead-worth.server");
    const value = await siteLeadValue(report.site.id, ga4.channels ?? null);
    return {
      ...result,
      worth: worthRange(
        result.perMonth,
        { sessions: ga4.organic.sessions, keySessions: ga4.organic.keySessions },
        value,
      ),
    };
  } catch (error) {
    console.error("Missed leads worth failed:", error);
    return result;
  }
}

/** Converting rates for the active site, or null when Analytics is not open, not set up, or not usable for leads. */
export async function leadRatesFor(user: {
  id: number;
  email: string;
  plan: PlanId;
}): Promise<import("../missed-leads").LeadRates | null> {
  const analytics = await import("./analytics.server");
  if (!analytics.analyticsOpen(user.email, user.plan)) return null;
  const { activeSiteId } = await import("./sites.server");
  const siteId = await activeSiteId(user.id);
  if (!siteId) return null;
  const ga4 = await analytics.latestReportFor(siteId).catch(() => null);
  if (!ga4 || ga4.organic.keySessions === undefined) return null;
  const { leadRates } = await import("../missed-leads");
  return leadRates({
    start: ga4.start,
    end: ga4.end,
    sessions: ga4.organic.sessions,
    keySessions: ga4.organic.keySessions,
    pages: ga4.organic.pages.map((p) => ({
      page: p.page,
      sessions: p.sessions,
      keySessions: p.keySessions ?? 0,
    })),
    propertyKeyEvents: ga4.propertyKeyEvents,
  });
}
