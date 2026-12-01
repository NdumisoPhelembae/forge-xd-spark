// Everything the GEO tab and the AI assistant connector show about AI
// visibility for the active site. Server only.
import type { AiVisitsSummary, GeoOverview } from "../geo-overview-api";

/** Everything the GEO tab shows for the active site. */
export async function overviewFor(user: {
  id: number;
  email: string;
  plan: import("../plans").PlanId;
  role: string;
}): Promise<GeoOverview> {
  const { activeSiteId } = await import("./sites.server");
  const { first } = await import("./db.server");
  const siteId = await activeSiteId(user.id);
  const site = siteId
    ? await first<{ url: string; gsc_property: string | null }>(
        "SELECT url, gsc_property FROM sites WHERE id = ?",
        [siteId],
      )
    : null;
  const scanMod = await import("./geo-scan.server");
  const mentionsMod = await import("./ai-mentions.server");
  const { latestImpressions } = await import("./ai-impressions.server");
  const { dfsConfigured } = await import("./dataforseo.server");
  const { planFor } = await import("../plans");
  const { usageFor } = await import("./usage.server");
  const scanAvailable = scanMod.scanAvailable(user.plan);
  const limit = planFor(user.plan).limits.citationPerMonth;
  const scansLeft =
    scanAvailable && limit !== null
      ? { limit, left: Math.max(0, limit - (await usageFor(user.id, "citation"))) }
      : null;
  const autoPick = siteId
    ? Boolean(
        site?.gsc_property ||
        (await first("SELECT 1 AS ok FROM site_pages WHERE site_id = ?", [siteId])),
      )
    : false;
  const scan = siteId ? await scanMod.latestScan(siteId) : null;
  const impressions = siteId ? await latestImpressions(siteId) : null;
  const mentionsAvailable = mentionsMod.mentionsAvailable(user.plan);
  const mentions = {
    available: mentionsAvailable,
    configured: dfsConfigured(),
    canCheck: siteId ? await mentionsMod.canCheckNow(siteId) : false,
    stored: siteId && mentionsAvailable ? await mentionsMod.latestMentions(siteId) : null,
  };
  let visits: AiVisitsSummary = { status: "soon" };
  let visitPages: Array<{ page: string; sessions: number }> | null = null;
  const ga4 = await import("./analytics.server");
  if (ga4.analyticsOpen(user.email, user.plan)) {
    const state = await ga4.analyticsState(user, siteId).catch(() => null);
    const r = state?.report;
    if (r) {
      visits = {
        status: "ready",
        period: `${r.start} to ${r.end}`,
        now: r.ai.sessions,
        before: r.ai.prevSessions,
        byAssistant: r.ai.byAssistant.map((a) => ({
          assistant: a.assistant,
          sessions: a.sessions,
        })),
      };
      visitPages = r.ai.pages.map((p) => ({ page: p.page, sessions: p.sessions }));
    } else visits = { status: "connect" };
  }
  const { joinPages } = await import("../ai-visibility");
  return {
    siteUrl: site?.url ?? null,
    scanAvailable,
    autoPick,
    scansLeft,
    scan,
    impressions,
    mentions,
    visits,
    pages: joinPages(
      impressions?.current ?? null,
      visitPages,
      scan?.scan ?? null,
      site?.url ?? null,
    ),
  };
}
