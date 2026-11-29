// Cannibalisation finder for SEO Intelligence (Starter and above, with
// Search Console connected). Pulls query and page pairs for the last 90
// days and keeps the latest result. Server only.
import { exec, first } from "./db.server";
import { activeSiteId } from "./sites.server";
import {
  CANNIBAL_DEFAULTS,
  findCannibalisation,
  type CannibalGroup,
  type PageRow,
} from "../cannibalisation";
import { planFor, type PlanId } from "../plans";
import { brandFromUrl, parseBrandTerms } from "../visibility-gap";
import { latestGapReport } from "./reports.server";
import { gsc, GscError, liveSite, reportWindow } from "./search-console.server";

export const CANNIBAL_KIND = "cannibalisation";
const PAGE_SIZE = 25000;
const MAX_PAGES = 4;
const MAX_GROUPS = 1000;

export class CannibalError extends Error {}

export type CannibalResult = {
  createdAt: string;
  siteUrl: string;
  groups: CannibalGroup[];
  total: number;
  minImpressions: number;
};

/** Query and page pairs for the report window, up to 100,000 rows. */
async function pairs(userId: number, property: string, fetcher: typeof fetch): Promise<PageRow[]> {
  const out: PageRow[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await gsc(
      userId,
      `/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
      {
        ...reportWindow(),
        type: "web",
        dimensions: ["query", "page"],
        rowLimit: PAGE_SIZE,
        startRow: page * PAGE_SIZE,
      },
      fetcher,
    );
    const list = (result["rows"] ?? []) as Array<{
      keys?: string[];
      clicks?: number;
      impressions?: number;
      position?: number;
    }>;
    for (const r of list) {
      if (!r.keys?.[0] || !r.keys[1]) continue;
      out.push({
        query: r.keys[0],
        page: r.keys[1],
        clicks: Math.round(r.clicks ?? 0),
        impressions: Math.round(r.impressions ?? 0),
        position: Number(r.position ?? 0),
      });
    }
    if (list.length < PAGE_SIZE) break;
  }
  return out;
}

export async function runCannibalisation(
  userId: number,
  plan: PlanId,
  fetcher: typeof fetch = fetch,
  siteId?: number | null,
): Promise<void> {
  if (!planFor(plan).limits.cannibalisation) {
    throw new CannibalError("The cannibalisation finder is on Starter and above.");
  }
  const site = await liveSite(userId, siteId);
  if (!site?.gsc_property) {
    throw new GscError("Connect Search Console and choose your property first.", "not_connected");
  }
  const report = await latestGapReport(userId, Number(site.id));
  const brandTerms =
    report && report.site.id === Number(site.id)
      ? report.settings.brandTerms
      : parseBrandTerms(brandFromUrl(site.url));
  const minImpressions = report?.settings.minImpressions ?? CANNIBAL_DEFAULTS.minImpressions;
  const rows = await pairs(userId, site.gsc_property, fetcher);
  const groups = findCannibalisation(rows, {
    brandTerms,
    minImpressions,
    minShare: CANNIBAL_DEFAULTS.minShare,
  });
  const result = await exec(
    "INSERT INTO reports (user_id, site_id, kind, source, settings, data) VALUES (?, ?, ?, 'search_console', ?, ?)",
    [
      userId,
      site.id,
      CANNIBAL_KIND,
      JSON.stringify({ minImpressions, total: groups.length }),
      JSON.stringify(groups.slice(0, MAX_GROUPS)),
    ],
  );
  // Only the latest result is kept: it is rebuilt from Search Console each time.
  await exec("DELETE FROM reports WHERE site_id = ? AND kind = ? AND id <> ?", [
    site.id,
    CANNIBAL_KIND,
    Number(result.insertId),
  ]);
}

export async function latestCannibalisation(
  userId: number,
  siteId?: number | null,
): Promise<CannibalResult | null> {
  const site = siteId ?? (await activeSiteId(userId));
  if (!site) return null;
  const row = await first<{
    settings: unknown;
    data: string;
    created_at: Date | string;
    url: string;
  }>(
    `SELECT r.settings, r.data, r.created_at, s.url FROM reports r JOIN sites s ON s.id = r.site_id
      WHERE r.user_id = ? AND r.kind = ? AND r.site_id = ? ORDER BY r.id DESC LIMIT 1`,
    [userId, CANNIBAL_KIND, site],
  );
  if (!row) return null;
  const settings = (typeof row.settings === "string" ? JSON.parse(row.settings) : row.settings) as {
    minImpressions?: number;
    total?: number;
  };
  let groups: CannibalGroup[] = [];
  try {
    groups = JSON.parse(row.data) as CannibalGroup[];
  } catch {
    groups = [];
  }
  return {
    createdAt: new Date(row.created_at).toISOString(),
    siteUrl: row.url,
    groups,
    total: Number(settings.total ?? groups.length),
    minImpressions: Number(settings.minImpressions ?? CANNIBAL_DEFAULTS.minImpressions),
  };
}
