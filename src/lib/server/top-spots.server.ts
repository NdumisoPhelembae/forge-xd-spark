// Who holds the top organic spot for a keyword, from the latest stored Google
// search check (gap report checks and the Competitor matrix share dfs_serp).
// Reads stored checks only; tracking a keyword is how a new check is queued.
// Server only.
import { first, rows } from "./db.server";
import { activeSiteId } from "./sites.server";
import { hostKey, type SerpItem } from "../matrix";
import { planFor, type PlanId } from "../plans";

export type TopSpot = { domain: string; url: string; you: boolean; checkedOn: string };

export type TopSpots = {
  spots: Record<string, TopSpot>;
  /** Keywords already in the Competitor matrix. */
  tracked: string[];
  /** Whether "Track it" can add keywords (matrix set up on a plan that includes it). */
  canTrack: boolean;
};

export async function topSpots(
  user: { id: number; plan: PlanId },
  raw: string[],
): Promise<TopSpots> {
  const empty: TopSpots = { spots: {}, tracked: [], canTrack: false };
  // Top spot comes from paid Google search checks, so Free does not get it.
  if (user.plan === "free") return empty;
  const siteId = await activeSiteId(user.id);
  if (!siteId) return empty;
  const site = await first<{ url: string }>("SELECT url FROM sites WHERE id = ?", [siteId]);
  if (!site) return empty;
  const own = hostKey(site.url);
  const keywords = [...new Set(raw.map((k) => k.trim().toLowerCase()).filter(Boolean))].slice(
    0,
    300,
  );
  const settings = await first<{ location: number }>(
    "SELECT location FROM matrix_settings WHERE site_id = ?",
    [siteId],
  );
  const tracked = (
    await rows<{ keyword: string }>("SELECT keyword FROM matrix_keywords WHERE site_id = ?", [
      siteId,
    ])
  ).map((r) => r.keyword.toLowerCase());
  const canTrack = Boolean(settings) && planFor(user.plan).limits.competitorKeywordsPerSite > 0;
  if (!keywords.length) return { spots: {}, tracked, canTrack };
  const { cpcLocation } = await import("./gap-cpc.server");
  const location = (await cpcLocation(siteId).catch(() => null)) ?? settings?.location ?? null;
  if (!location) return { spots: {}, tracked, canTrack };
  const list = await rows<{ keyword: string; items: string; fetched_at: Date | string }>(
    `SELECT keyword, items, fetched_at FROM dfs_serp
      WHERE location = ? AND fetched_at > UTC_TIMESTAMP() - INTERVAL 45 DAY
        AND keyword IN (${keywords.map(() => "?").join(",")})
      ORDER BY id DESC`,
    [location, ...keywords],
  );
  const spots: Record<string, TopSpot> = {};
  for (const r of list) {
    const k = r.keyword.toLowerCase();
    if (spots[k]) continue;
    let items: SerpItem[];
    try {
      items = JSON.parse(r.items) as SerpItem[];
    } catch {
      continue;
    }
    const top = [...items].filter((i) => i?.domain).sort((a, b) => a.rank - b.rank)[0];
    if (!top) continue;
    const d = hostKey(top.domain);
    spots[k] = {
      domain: d,
      url: top.url,
      you: d === own || d.endsWith(`.${own}`),
      checkedOn: (r.fetched_at instanceof Date
        ? r.fetched_at.toISOString()
        : String(r.fetched_at)
      ).slice(0, 10),
    };
  }
  return { spots, tracked, canTrack };
}
