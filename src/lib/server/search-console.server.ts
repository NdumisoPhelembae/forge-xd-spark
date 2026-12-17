// Live Search Console data for SEO Intelligence (Starter and above):
// tokens, properties, the Visibility Gap pull and the weekly refresh.
// Only the Search Analytics query data needed for the report is read, as the
// privacy policy's Google user data section describes. Server only.
import { decrypt, encrypt } from "./crypto.server";
import { activeSiteId, setActiveSite } from "./sites.server";
import { exec, first, rows } from "./db.server";
import { refreshAccessToken, revokeToken } from "./google-auth.server";
import {
  latestGapReport,
  normaliseSiteUrl,
  ReportError,
  saveGapReport,
  siteForUpload,
} from "./reports.server";
import { planFor, type PlanId } from "../plans";
import { MAX_POSITION, type QueryRow } from "../visibility-gap";

const API = "https://www.googleapis.com/webmasters/v3";
/** Days of data per pull: SOP-001 asks for at least the last 90 days. */
export const WINDOW_DAYS = 90;
/** Search Console data settles after about 2 days. */
export const LAG_DAYS = 2;
export const REFRESH_DAYS = 7;
/** Paid plans can also update by hand once a day: Search Console's data changes daily. */
export const MANUAL_REFRESH_HOURS = 24;
/** The most Search Console returns in one request. */
const ROW_LIMIT = 25000;

export class GscError extends Error {
  constructor(
    message: string,
    readonly code:
      "not_connected" | "reconnect" | "no_property" | "no_data" | "limit" | "failed" = "failed",
  ) {
    super(message);
  }
}

type ConnectionRow = {
  access_token_enc: string;
  refresh_token_enc: string | null;
  expires_at: Date | string;
};

export async function isConnected(userId: number): Promise<boolean> {
  // The same connection may hold only Google Analytics.
  return Boolean(
    await first(
      "SELECT 1 AS ok FROM google_connections WHERE user_id = ? AND scope LIKE '%webmasters.readonly%'",
      [userId],
    ),
  );
}

/**
 * A valid access token, refreshed when it is about to expire. Analytics uses its
 * own connection when it has one (it can be another Google account), otherwise
 * the Search Console one when that also carries Analytics (older connections).
 */
export async function accessTokenFor(
  userId: number,
  fetcher: typeof fetch = fetch,
  purpose: "gsc" | "analytics" = "gsc",
): Promise<string> {
  let table = "google_connections";
  if (purpose === "analytics") {
    const own = await first<{ user_id: number }>(
      "SELECT user_id FROM google_analytics_connections WHERE user_id = ?",
      [userId],
    ).catch(() => null);
    if (own) table = "google_analytics_connections";
  }
  const row = await first<ConnectionRow>(
    `SELECT access_token_enc, refresh_token_enc, expires_at FROM ${table} WHERE user_id = ?`,
    [userId],
  );
  if (!row) throw new GscError("Connect Search Console first.", "not_connected");
  if (new Date(row.expires_at).getTime() > Date.now() + 60_000)
    return decrypt(row.access_token_enc);
  if (!row.refresh_token_enc) {
    throw new GscError("Please reconnect Search Console.", "reconnect");
  }
  const fresh = await refreshAccessToken(decrypt(row.refresh_token_enc), fetcher);
  if (fresh === "revoked") {
    await exec(`DELETE FROM ${table} WHERE user_id = ?`, [userId]);
    const { markDisconnected } = await import("./google-data-purge.server");
    await markDisconnected(userId, purpose === "analytics" ? "ga" : "gsc");
    throw new GscError(
      "Search Console access was removed in your Google account. Please reconnect it.",
      "reconnect",
    );
  }
  await exec(
    `UPDATE ${table} SET access_token_enc = ?, expires_at = UTC_TIMESTAMP() + INTERVAL ? SECOND
      WHERE user_id = ?`,
    [encrypt(fresh.access_token), Math.max(60, fresh.expires_in - 60), userId],
  );
  return fresh.access_token;
}

export async function gsc(
  userId: number,
  path: string,
  body?: unknown,
  fetcher: typeof fetch = fetch,
): Promise<Record<string, unknown>> {
  const token = await accessTokenFor(userId, fetcher);
  const response = await fetcher(`${API}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 401) {
    throw new GscError("Please reconnect Search Console.", "reconnect");
  }
  if (response.status === 403) {
    throw new GscError(
      "Your Google account does not have access to that Search Console property.",
      "no_property",
    );
  }
  if (!response.ok) {
    console.error(
      "Search Console API error:",
      response.status,
      await response.text().catch(() => ""),
    );
    throw new GscError("Search Console could not be reached. Please try again later.");
  }
  return (await response.json()) as Record<string, unknown>;
}

export type Property = { siteUrl: string; label: string; permission: string };

/** Properties the user can read, domain properties first. */
export async function listProperties(
  userId: number,
  fetcher: typeof fetch = fetch,
): Promise<Property[]> {
  const result = await gsc(userId, "/sites", undefined, fetcher);
  const entries = (result["siteEntry"] ?? []) as Array<{
    siteUrl?: string;
    permissionLevel?: string;
  }>;
  return entries
    .filter((e) => typeof e.siteUrl === "string" && e.permissionLevel !== "siteUnverifiedUser")
    .map((e) => ({
      siteUrl: String(e.siteUrl),
      label: String(e.siteUrl).startsWith("sc-domain:")
        ? `${String(e.siteUrl).slice(10)} (domain)`
        : String(e.siteUrl),
      permission: String(e.permissionLevel ?? ""),
    }))
    .sort(
      (a, b) =>
        Number(b.siteUrl.startsWith("sc-domain:")) - Number(a.siteUrl.startsWith("sc-domain:")) ||
        a.label.localeCompare(b.label),
    );
}

export function day(offset: number, now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - offset);
  return d.toISOString().slice(0, 10);
}

export function reportWindow(now = new Date()): { startDate: string; endDate: string } {
  return { startDate: day(LAG_DAYS + WINDOW_DAYS - 1, now), endDate: day(LAG_DAYS, now) };
}

/** Query rows for the Visibility Gap: web search, the last 90 settled days. */
export async function fetchQueryRows(
  userId: number,
  property: string,
  fetcher: typeof fetch = fetch,
): Promise<QueryRow[]> {
  const result = await gsc(
    userId,
    `/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
    { ...reportWindow(), dimensions: ["query"], type: "web", rowLimit: ROW_LIMIT },
    fetcher,
  );
  const list = (result["rows"] ?? []) as Array<{
    keys?: string[];
    clicks?: number;
    impressions?: number;
    ctr?: number;
    position?: number;
  }>;
  return list
    .filter((r) => r.keys?.[0])
    .map((r) => ({
      query: String(r.keys![0]).slice(0, 300),
      clicks: Math.round(r.clicks ?? 0),
      impressions: Math.round(r.impressions ?? 0),
      ctr: Number(r.ctr ?? 0),
      position: Number(r.position ?? 0),
    }));
}

type SiteRow = { id: number; url: string; gsc_property: string | null };

/** The active site (or the given one) when it is linked to a Search Console property. */
export async function liveSite(userId: number, siteId?: number | null): Promise<SiteRow | null> {
  const id = siteId ?? (await activeSiteId(userId));
  if (!id) return null;
  return first<SiteRow>(
    "SELECT id, url, gsc_property FROM sites WHERE id = ? AND user_id = ? AND gsc_property IS NOT NULL",
    [id, userId],
  );
}

/** Pulls the latest data and saves it as a new Visibility Gap report. */
export async function refreshLiveReport(
  userId: number,
  plan: PlanId,
  fetcher: typeof fetch = fetch,
  siteId?: number | null,
): Promise<number> {
  if (!planFor(plan).limits.liveSearchConsole) {
    throw new GscError("Live Search Console data is on Starter and above.");
  }
  const site = await liveSite(userId, siteId);
  if (!site?.gsc_property)
    throw new GscError("Choose a Search Console property first.", "no_property");
  const data = await fetchQueryRows(userId, site.gsc_property, fetcher);
  if (!data.length) {
    throw new GscError(
      "Search Console has no search queries for this property in the last 90 days yet.",
      "no_data",
    );
  }
  // Keep the user's brand names and cost per click from their last report.
  const previous = await latestGapReport(userId, Number(site.id));
  const base =
    previous && previous.site.id === site.id
      ? {
          brandTerms: previous.settings.brandTerms.join(", "),
          cpc: previous.settings.cpc,
          minImpressions: previous.settings.minImpressions,
        }
      : {};
  // Only positions 1 to 5 are scored, so only those are stored; the total is kept for the summary.
  const inScope = data.filter((row) => row.position > 0 && row.position <= MAX_POSITION);
  if (!inScope.length) {
    throw new GscError(
      "None of this property's searches rank in positions 1 to 5 yet, so there is no click gap to measure.",
      "no_data",
    );
  }
  return saveGapReport(
    userId,
    plan,
    {
      siteUrl: site.url,
      settings: { ...base, months: 3, totalQueries: data.length },
      rows: inScope,
    },
    "search_console",
  );
}

/** Links a property to the user's site, then pulls its first report. */
/**
 * Plans with a monthly allowance of live pulls (Free: 1) use one here. Returns
 * a function that gives it back if the pull fails.
 */
export async function takeLivePull(userId: number, plan: PlanId): Promise<() => Promise<void>> {
  const limit = planFor(plan).limits.livePullsPerMonth;
  if (limit === null) return async () => undefined;
  const { consume, refund } = await import("./usage.server");
  const used = await consume(userId, "live_pull", limit);
  if (!used.allowed) {
    throw new GscError(
      `Your plan includes ${limit} live Search Console update${limit === 1 ? "" : "s"} a month. The next one is available on the 1st, or upgrade to Starter for weekly updates.`,
      "limit",
    );
  }
  return () => refund(userId, "live_pull");
}

/** Live pulls left this month, for plans with a monthly allowance. */
export async function livePullsLeft(userId: number, plan: PlanId): Promise<number | null> {
  const limit = planFor(plan).limits.livePullsPerMonth;
  if (limit === null) return null;
  const { usageFor } = await import("./usage.server");
  return Math.max(0, limit - (await usageFor(userId, "live_pull")));
}

export async function chooseProperty(
  userId: number,
  plan: PlanId,
  property: string,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const properties = await listProperties(userId, fetcher);
  if (!properties.some((p) => p.siteUrl === property)) {
    throw new GscError("That property is not in your Search Console account.", "no_property");
  }
  let url: string;
  try {
    url = normaliseSiteUrl(property);
  } catch (error) {
    throw new GscError(
      error instanceof ReportError ? error.message : "That property cannot be used.",
    );
  }
  const site = await siteForUpload(userId, plan, url);
  await exec("UPDATE sites SET gsc_property = ? WHERE id = ?", [property, site.id]);
  await setActiveSite(userId, Number(site.id));
  const giveBack = await takeLivePull(userId, plan);
  try {
    await refreshLiveReport(userId, plan, fetcher, Number(site.id));
  } catch (error) {
    await giveBack();
    throw error;
  }
}

export async function disconnect(userId: number): Promise<void> {
  const row = await first<ConnectionRow & { google_email: string | null }>(
    "SELECT access_token_enc, refresh_token_enc, expires_at, google_email FROM google_connections WHERE user_id = ?",
    [userId],
  );
  const ga = await first<{ google_email: string | null }>(
    "SELECT google_email FROM google_analytics_connections WHERE user_id = ?",
    [userId],
  ).catch(() => null);
  if (row) {
    try {
      await revokeToken(decrypt(row.refresh_token_enc ?? row.access_token_enc));
    } catch {
      /* the token is removed below either way */
    }
  }
  await exec("DELETE FROM google_connections WHERE user_id = ?", [userId]);
  await exec("UPDATE sites SET gsc_property = NULL WHERE user_id = ?", [userId]);
  // Google revokes every permission that Google account gave, so Analytics stops too,
  // unless Analytics is connected with a different Google account.
  const otherAccount =
    Boolean(ga?.google_email && row?.google_email) && ga!.google_email !== row!.google_email;
  if (!otherAccount) {
    const { disconnectAnalytics } = await import("./analytics.server");
    await disconnectAnalytics(userId, { revoke: false });
  }
  // Disconnecting is not deleting: everything is kept, with no deletion clock.
  // Shared report links pause until the owner reconnects or turns them back on.
  const { pauseShares } = await import("./google-data-purge.server");
  await pauseShares(userId);
  await (await import("./activity.server")).logAction(userId, "gsc_disconnected");
}

export async function lastLiveRefresh(
  userId: number,
  siteId?: number | null,
): Promise<Date | null> {
  const id = siteId ?? (await activeSiteId(userId));
  if (!id) return null;
  const row = await first<{ at: Date | string | null }>(
    "SELECT MAX(created_at) AS at FROM reports WHERE user_id = ? AND site_id = ? AND kind = 'visibility_gap' AND source = 'search_console'",
    [userId, id],
  );
  return row?.at ? new Date(row.at) : null;
}

/** Sites whose live report is due for its refresh (weekly, monthly on Free), oldest first. */
export async function dueForRefresh(
  limit = 20,
): Promise<Array<{ id: number; plan: PlanId; siteId: number }>> {
  const due = await rows<{ id: number; plan: string; site_id: number }>(
    `SELECT u.id, u.plan, s.id AS site_id FROM sites s
       JOIN users u ON u.id = s.user_id
       JOIN google_connections g ON g.user_id = u.id
       LEFT JOIN (SELECT site_id, MAX(created_at) AS last FROM reports
                   WHERE kind = 'visibility_gap' AND source = 'search_console' GROUP BY site_id) r
         ON r.site_id = s.id
      WHERE s.gsc_property IS NOT NULL
        AND (s.gsc_empty_at IS NULL OR s.gsc_empty_at < UTC_TIMESTAMP() - INTERVAL 1 DAY)
        AND (r.last IS NULL OR r.last < UTC_TIMESTAMP() - INTERVAL
             (CASE WHEN u.plan = 'free' THEN 30 ELSE ? END) DAY)
      ORDER BY r.last LIMIT ?`,
    [REFRESH_DAYS, limit],
  );
  return due.map((d) => ({
    id: Number(d.id),
    plan: planFor(d.plan).id,
    siteId: Number(d.site_id),
  }));
}

/**
 * A property with nothing to measure yet (a new site, or none of its searches
 * in positions 1 to 5) is not a failure: it is checked again the next day
 * instead of every hour, and nobody is alerted (8 December 2026).
 */
export async function markNothingToMeasure(siteId: number): Promise<void> {
  await exec("UPDATE sites SET gsc_empty_at = UTC_TIMESTAMP() WHERE id = ?", [siteId]);
}

/** Deletes reports older than each plan keeps (Free keeps only its latest). */
export async function pruneHistory(): Promise<void> {
  await exec(
    `DELETE r FROM reports r JOIN users u ON u.id = r.user_id
      WHERE (u.plan IN ('starter', 'pro') AND r.created_at < UTC_TIMESTAMP() - INTERVAL 12 MONTH)
         OR (u.plan IN ('agency', 'enterprise') AND r.created_at < UTC_TIMESTAMP() - INTERVAL 16 MONTH)`,
  );
  await exec(
    `DELETE c FROM citation_assessments c JOIN users u ON u.id = c.user_id
      WHERE (c.result IS NULL AND c.created_at < UTC_TIMESTAMP() - INTERVAL 1 DAY)
         OR (u.plan IN ('free', 'starter', 'pro') AND c.created_at < UTC_TIMESTAMP() - INTERVAL 12 MONTH)
         OR (u.plan IN ('agency', 'enterprise') AND c.created_at < UTC_TIMESTAMP() - INTERVAL 16 MONTH)`,
  );
  await exec(
    `DELETE c FROM site_crawls c JOIN users u ON u.id = c.user_id
      WHERE (u.plan IN ('free', 'starter', 'pro') AND c.created_at < UTC_TIMESTAMP() - INTERVAL 12 MONTH)
         OR (u.plan IN ('agency', 'enterprise') AND c.created_at < UTC_TIMESTAMP() - INTERVAL 16 MONTH)`,
  );
}
