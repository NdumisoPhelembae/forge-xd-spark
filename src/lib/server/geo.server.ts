// GEO page checks for SEO Intelligence: metering, fetching and storage.
// The page is analysed in the browser (src/lib/geo-check.ts); the server
// fetches it, counts the check and stores the result. Server only.
import { exec, first } from "./db.server";
import { fetchPublicPage, validateTarget } from "../page-fetch.server";
import { cleanGeoResult, type GeoResult } from "../geo-check";
import type { AccessInput } from "../ai-access";
import { geoAllowance, planFor, type PlanId } from "../plans";
import { consume, consumeForDevice, refund, refundDevice, usageFor } from "./usage.server";

export type GeoUsage = { used: number; limit: number | null };

export type GeoStart =
  | {
      ok: true;
      id: number;
      url: string;
      html: string;
      homeDescription: string | null;
      /** robots.txt and firewall answers for AI crawlers. */
      access: AccessInput;
      usage: GeoUsage;
    }
  | { ok: false; error: string; limitReached?: boolean; usage: GeoUsage };

export type StoredGeoCheck = { id: number; createdAt: string; result: GeoResult };

function limitFor(plan: PlanId): number {
  return geoAllowance(planFor(plan));
}

export async function geoUsage(userId: number, plan: PlanId): Promise<GeoUsage> {
  const limit = limitFor(plan);
  return {
    used: await usageFor(userId, "geo_check"),
    limit: Number.isFinite(limit) ? limit : null,
  };
}

/** Pulls the meta description out of raw HTML without a DOM. */
export function metaDescriptionFromHtml(html: string): string | null {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    if (!/\bname\s*=\s*["']?description["']?/i.test(tag)) continue;
    const content = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const value = (content?.[1] ?? content?.[2] ?? "").trim();
    if (value)
      return value
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"')
        .replace(/&#0?39;/g, "'");
  }
  return null;
}

export async function startGeoCheck(
  user: { id: number; plan: PlanId },
  rawUrl: string,
  fingerprint: string,
): Promise<GeoStart> {
  const limit = limitFor(user.plan);
  const usageNow = async () => geoUsage(user.id, user.plan);

  const typed = rawUrl.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`;
  try {
    validateTarget(withScheme);
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Enter a full web address.",
      usage: await usageNow(),
    };
  }

  const metered = await consume(user.id, "geo_check", limit);
  const limitMessage = `You have used all ${limit} GEO checks for this month. They reset on the 1st, or upgrade to Starter for 20 a month.`;
  if (!metered.allowed) {
    return { ok: false, error: limitMessage, limitReached: true, usage: await usageNow() };
  }
  // Free checks are also counted per device, so extra accounts do not reset them.
  const perDevice = user.plan === "free";
  if (perDevice && !(await consumeForDevice(fingerprint, "geo_check", limit))) {
    await refund(user.id, "geo_check");
    return { ok: false, error: limitMessage, limitReached: true, usage: await usageNow() };
  }

  const page = await fetchPublicPage(withScheme, { checkOgImage: false });
  if (!page.ok) {
    // A page we could not read does not use up a check.
    await refund(user.id, "geo_check");
    if (perDevice) await refundDevice(fingerprint, "geo_check");
    return { ok: false, error: page.error, usage: await usageNow() };
  }

  let homeDescription: string | null = null;
  const pageUrl = new URL(page.url);
  if (pageUrl.pathname.replace(/\/+$/, "") !== "") {
    const home = await fetchPublicPage(pageUrl.origin + "/", { checkOgImage: false });
    if (home.ok) homeDescription = metaDescriptionFromHtml(home.html);
  }

  const inserted = await exec("INSERT INTO geo_checks (user_id, url) VALUES (?, ?)", [
    user.id,
    page.url.slice(0, 2048),
  ]);
  return {
    ok: true,
    id: Number(inserted.insertId),
    url: page.url,
    html: page.html,
    homeDescription,
    access: await (await import("./ai-access.server")).accessFor(pageUrl.origin),
    usage: await usageNow(),
  };
}

/** Stores the analysed result against the check the server started. */
export async function saveGeoResult(
  user: { id: number; plan: PlanId },
  id: number,
  input: unknown,
): Promise<boolean> {
  const result = cleanGeoResult(input);
  if (!result || !Number.isInteger(id)) return false;
  const row = await first<{ url: string }>(
    "SELECT url FROM geo_checks WHERE id = ? AND user_id = ? AND result IS NULL",
    [id, user.id],
  );
  if (!row) return false;
  result.url = row.url;
  await exec("UPDATE geo_checks SET result = ? WHERE id = ? AND user_id = ?", [
    JSON.stringify(result),
    id,
    user.id,
  ]);
  if (planFor(user.plan).limits.historyMonths === "latest") {
    await exec("DELETE FROM geo_checks WHERE user_id = ? AND id <> ?", [user.id, id]);
  }
  return true;
}

export async function latestGeoCheck(userId: number): Promise<StoredGeoCheck | null> {
  const row = await first<{ id: number; result: string; created_at: Date | string }>(
    `SELECT id, result, created_at FROM geo_checks
      WHERE user_id = ? AND result IS NOT NULL
      ORDER BY created_at DESC, id DESC LIMIT 1`,
    [userId],
  );
  if (!row) return null;
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(row.result);
  } catch {
    return null;
  }
  const result = cleanGeoResult(parsed);
  if (!result) return null;
  return { id: Number(row.id), createdAt: new Date(row.created_at).toISOString(), result };
}
