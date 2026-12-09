// Overview cards (9 December 2026): one card per area on the Progress tab, each
// with its headline number, a small trend where history is real, and the tab
// to open. Built only from data the tool already stores; an area with nothing
// yet is left out rather than shown empty. Server only.
import { first, rows } from "./db.server";
import { activeSiteId } from "./sites.server";
import { planFor, type PlanId } from "../plans";

type User = { id: number; email: string; plan: PlanId };

export type OverviewCard = {
  id: "gap" | "ctr" | "audit" | "sales";
  /** The area, as a label. */
  area: string;
  value: string;
  /** One line of meaning under the number. */
  detail: string;
  trend?: number[];
  /** Lower is better for this number (missed clicks, problems). */
  lowerIsBetter?: boolean;
  tab: "gap" | "ctr" | "audit" | "sales";
};

const num = (n: number) => Math.round(n).toLocaleString("en-GB");

export async function overviewCards(user: User): Promise<OverviewCard[]> {
  const siteId = await activeSiteId(user.id);
  if (!siteId) return [];
  const limits = planFor(user.plan).limits;
  const cards: OverviewCard[] = [];

  // Rankings: missed clicks a month from the Visibility Gap, report by report.
  try {
    const { gapHistory } = await import("./reports.server");
    const points = (await gapHistory(user.id, user.plan, 8)).filter(
      (p) => p.source === "search_console",
    );
    if (points.length) {
      const latest = points[0]!;
      cards.push({
        id: "gap",
        area: "Rankings",
        value: num(latest.missedClicksPerMonth),
        detail: `missed clicks a month, across ${num(latest.keywordsToFix)} keyword${latest.keywordsToFix === 1 ? "" : "s"} to fix`,
        ...(points.length >= 3
          ? { trend: points.map((p) => p.missedClicksPerMonth).reverse() }
          : {}),
        lowerIsBetter: true,
        tab: "gap",
      });
    }
  } catch (error) {
    console.error("Overview card (rankings) failed:", error);
  }

  // Content: title and meta tests.
  if (limits.ctrOptimization) {
    const counts = await rows<{ status: string; n: number }>(
      "SELECT status, COUNT(*) AS n FROM ctr_tests WHERE site_id = ? GROUP BY status",
      [siteId],
    ).catch(() => []);
    const by = (s: string) => Number(counts.find((c) => c.status === s)?.n ?? 0);
    const total = counts.reduce((n, c) => n + Number(c.n), 0);
    if (total) {
      const won = by("on_track") + by("visibility_up");
      cards.push({
        id: "ctr",
        area: "Content",
        value: `${won} of ${total - by("testing")}`,
        detail:
          by("testing") > 0
            ? `title tests won so far, ${by("testing")} still running`
            : "title tests won so far",
        tab: "ctr",
      });
    }
  }

  // Site health: open problems in the latest audit.
  const audit = await first<{ result: string | null }>(
    "SELECT result FROM site_crawls WHERE site_id = ? AND status = 'done' AND result IS NOT NULL ORDER BY id DESC LIMIT 1",
    [siteId],
  ).catch(() => null);
  if (audit?.result) {
    try {
      const r = JSON.parse(audit.result) as import("../site-audit").AuditResult;
      const urgent = r.summary.counts.Critical + r.summary.counts.High;
      cards.push({
        id: "audit",
        area: "Site health",
        value: num(urgent),
        detail:
          urgent === 1 ? "Critical or High problem to fix" : "Critical and High problems to fix",
        lowerIsBetter: true,
        tab: "audit",
      });
    } catch {
      // An unreadable audit leaves the card out.
    }
  }

  // Sales: search's share of last month's leads, only when tracking records real leads.
  if (limits.salesByChannel) {
    try {
      const { latestReportFor } = await import("./analytics.server");
      const ga = await latestReportFor(siteId);
      const { trackingCheck } = await import("../lead-worth");
      const ch = ga?.channels;
      if (ga && ch && ["ok", "few_visits"].includes(trackingCheck(ga).status)) {
        const { SEARCH_KEYS } = await import("../channels");
        const share = (i: number) => {
          const all = ch.byChannel.reduce((n, c) => n + c.months[i]!.leads, 0);
          const search = ch.byChannel
            .filter((c) => SEARCH_KEYS.includes(c.key))
            .reduce((n, c) => n + c.months[i]!.leads, 0);
          return all ? Math.round((search / all) * 100) : null;
        };
        const last = ch.months.length - 1;
        const now = last >= 0 ? share(last) : null;
        if (now !== null) {
          const trend = ch.months
            .map((_, i) => share(i))
            .filter((v): v is number => v !== null)
            .slice(-12);
          cards.push({
            id: "sales",
            area: "Sales",
            value: `${now}%`,
            detail: "of last month's leads came from search",
            ...(trend.length >= 3 ? { trend } : {}),
            tab: "sales",
          });
        }
      }
    } catch (error) {
      console.error("Overview card (sales) failed:", error);
    }
  }
  return cards;
}
