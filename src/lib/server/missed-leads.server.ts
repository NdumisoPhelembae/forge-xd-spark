// Missed leads for a Visibility Gap report, from the site's latest Google
// Analytics report and the ranking page per keyword stored with the
// Search Console trends. Server only. Logic: src/lib/missed-leads.ts.
import { missedLeads, type MissedLeads } from "../missed-leads";
import { analyse } from "../visibility-gap";
import type { PlanId } from "../plans";
import type { StoredGapReport } from "./reports.server";

/** Missed leads for a report, or undefined when Analytics is not open or not set up for its site. */
export async function leadsFor(
  user: { id: number; email: string; plan: PlanId },
  report: StoredGapReport,
): Promise<MissedLeads | undefined> {
  const { analyticsOpen, latestReportFor } = await import("./analytics.server");
  if (!analyticsOpen(user.email, user.plan)) return undefined;
  const ga4 = await latestReportFor(report.site.id);
  if (!ga4) return undefined;
  const { latestTrends } = await import("./gsc-trends.server");
  const landing = (await latestTrends(report.site.id).catch(() => null))?.trends.landing ?? {};
  const analysis = analyse(report.rows, report.settings, report.cpcs);
  return missedLeads(
    analysis.nonBranded.scored,
    report.settings.months || 1,
    {
      start: ga4.start,
      end: ga4.end,
      sessions: ga4.organic.sessions,
      keyEvents: ga4.organic.keyEvents,
      pages: ga4.organic.pages,
      propertyKeyEvents: ga4.propertyKeyEvents,
    },
    landing,
  );
}
