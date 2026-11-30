// Automatic cost per click for the Visibility Gap (Agency). Each site picks the
// country its customers search from; the keywords that need fixing are queued
// for the grouped daily search volume task, whose results already carry Google
// Ads cost per click. Results are shared across accounts and kept 30 days, so a
// keyword and country is paid for at most once a month. Server only.
import { exec, first, rows } from "./db.server";
import { COUNTRIES } from "../matrix";
import { planFor, type PlanId } from "../plans";
import { analyse, type CpcMap } from "../visibility-gap";
import type { StoredGapReport } from "./reports.server";

/** Keywords queued per site, most missed clicks first. */
export const MAX_CPC_KEYWORDS = 300;

export class CpcError extends Error {}

export type CpcState = {
  available: boolean;
  /** The country prices are for; null until one is chosen. */
  location: number | null;
  /** Listed keywords still waiting for a price. */
  waiting: number;
};

/**
 * Google Ads accepts keywords of up to 80 characters and 10 words, without
 * symbols. Searches outside that are left out rather than rewritten.
 */
export function priceable(query: string): boolean {
  const q = query.trim();
  return (
    q.length > 0 &&
    q.length <= 80 &&
    q.split(/\s+/).length <= 10 &&
    /^[\p{L}\p{N}\s'.&-]+$/u.test(q)
  );
}

/** The site's chosen country, or the Competitors tab's country when none is chosen. */
export async function cpcLocation(siteId: number): Promise<number | null> {
  const row = await first<{ cpc_location: number | null; location: number | null }>(
    `SELECT s.cpc_location, m.location FROM sites s
       LEFT JOIN matrix_settings m ON m.site_id = s.id WHERE s.id = ?`,
    [siteId],
  );
  const loc = row?.cpc_location ?? row?.location ?? null;
  return loc === null ? null : Number(loc);
}

export async function setCpcLocation(
  plan: PlanId,
  siteId: number,
  location: unknown,
  report: StoredGapReport | null,
): Promise<void> {
  if (!planFor(plan).limits.autoCpc)
    throw new CpcError("Automatic cost per click comes with the Agency plan.");
  const code = Number(location);
  if (!COUNTRIES.some((c) => c.code === code)) throw new CpcError("Choose a country.");
  await exec("UPDATE sites SET cpc_location = ? WHERE id = ?", [code, siteId]);
  if (report && report.site.id === siteId) await queueKeywords(siteId, code, report);
}

/** Replaces a site's queued keywords with the ones its report needs priced. */
export async function queueKeywords(
  siteId: number,
  location: number,
  report: StoredGapReport,
): Promise<number> {
  const a = analyse(report.rows, report.settings);
  const wanted = a.nonBranded.scored
    .filter((r) => r.status === "underperforming" && priceable(r.query))
    .sort((x, y) => y.missedClicks - x.missedClicks)
    .slice(0, MAX_CPC_KEYWORDS)
    .map((r) => r.query.trim().toLowerCase().slice(0, 120));
  await exec("DELETE FROM cpc_keywords WHERE site_id = ?", [siteId]);
  for (const keyword of new Set(wanted))
    await exec("INSERT IGNORE INTO cpc_keywords (site_id, keyword, location) VALUES (?, ?, ?)", [
      siteId,
      keyword,
      location,
    ]);
  return wanted.length;
}

/** Hourly, before the volume request: keeps every Agency site's queue in step with its latest report. */
export async function queueAll(): Promise<void> {
  const { latestGapReport } = await import("./reports.server");
  const list = await rows<{ site_id: number; user_id: number; plan: string }>(
    `SELECT s.id AS site_id, u.id AS user_id, u.plan FROM sites s JOIN users u ON u.id = s.user_id
      WHERE u.plan IN ('agency', 'enterprise')`,
  );
  for (const s of list) {
    if (!planFor(s.plan).limits.autoCpc) continue;
    const siteId = Number(s.site_id);
    const location = await cpcLocation(siteId);
    if (location === null) continue;
    const report = await latestGapReport(Number(s.user_id), siteId);
    if (report) await queueKeywords(siteId, location, report);
  }
  // Sites that left Agency stop asking for prices.
  await exec(
    `DELETE c FROM cpc_keywords c JOIN sites s ON s.id = c.site_id JOIN users u ON u.id = s.user_id
      WHERE u.plan NOT IN ('agency', 'enterprise')`,
  );
}

/** Known prices for a report's keywords in the site's country. */
export async function cpcMap(report: StoredGapReport, plan: PlanId): Promise<CpcMap | undefined> {
  if (!planFor(plan).limits.autoCpc) return undefined;
  const location = await cpcLocation(report.site.id);
  if (location === null) return undefined;
  const keywords = [...new Set(report.rows.map((r) => r.query.trim().toLowerCase()))];
  const map: CpcMap = {};
  for (let i = 0; i < keywords.length; i += 500) {
    const chunk = keywords.slice(i, i + 500);
    const found = await rows<{ keyword: string; cpc: number | null }>(
      `SELECT keyword, cpc FROM dfs_volume WHERE location = ? AND cpc IS NOT NULL AND keyword IN (${chunk
        .map(() => "?")
        .join(",")})`,
      [location, ...chunk],
    );
    for (const f of found) if (Number(f.cpc) > 0) map[f.keyword] = Number(f.cpc);
  }
  return map;
}

export async function cpcState(report: StoredGapReport | null, plan: PlanId): Promise<CpcState> {
  const available = planFor(plan).limits.autoCpc;
  if (!available || !report) return { available, location: null, waiting: 0 };
  const location = await cpcLocation(report.site.id);
  if (location === null) return { available, location, waiting: 0 };
  // Queued keywords with no price row yet; a price of zero means Google Ads has none.
  const row = await first<{ n: number }>(
    `SELECT COUNT(*) AS n FROM cpc_keywords c
       LEFT JOIN dfs_volume v ON v.keyword = c.keyword AND v.location = c.location
      WHERE c.site_id = ? AND c.location = ? AND v.keyword IS NULL`,
    [report.site.id, location],
  );
  return { available, location, waiting: Number(row?.n ?? 0) };
}
