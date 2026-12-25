// When Google was last checked for each paid site's Visibility Gap and
// Competitors keywords, for the admin page only. Server only.
import { rows } from "./db.server";
import { lastCheckOf, type SiteChecks } from "../last-check";
import { planFor } from "../plans";

const PAID = "('starter', 'pro', 'agency', 'enterprise')";

export async function siteChecks(): Promise<SiteChecks[]> {
  const { lastGapCheck } = await import("./gap-cpc.server");
  const { latestGapReport } = await import("./reports.server");
  const sites = await rows<{ id: number; user_id: number; url: string; plan: string }>(
    `SELECT s.id, s.user_id, s.url, u.plan FROM sites s JOIN users u ON u.id = s.user_id
      WHERE u.plan IN ${PAID} ORDER BY s.url, s.id`,
  );
  const tracked = await rows<{ site_id: number; at: string | null }>(
    `SELECT k.site_id, DATE_FORMAT(MAX(s.captured_on), '%Y-%m-%d') AS at
       FROM matrix_keywords k
       JOIN sites x ON x.id = k.site_id JOIN users u ON u.id = x.user_id
       LEFT JOIN matrix_settings m ON m.site_id = k.site_id
       LEFT JOIN matrix_snapshots s ON s.keyword_id = k.id AND s.location = m.location
      WHERE u.plan IN ${PAID} GROUP BY k.id, k.site_id`,
  );
  const out: SiteChecks[] = [];
  for (const s of sites) {
    const id = Number(s.id);
    const dates = tracked.filter((t) => Number(t.site_id) === id).map((t) => t.at);
    const report = await latestGapReport(Number(s.user_id), id).catch(() => null);
    const gap = report
      ? await lastGapCheck(report, planFor(s.plan).id).catch(() => undefined)
      : undefined;
    const competitors = dates.length ? lastCheckOf(dates) : null;
    if (gap || competitors) out.push({ siteId: id, url: s.url, gap: gap ?? null, competitors });
  }
  return out;
}
