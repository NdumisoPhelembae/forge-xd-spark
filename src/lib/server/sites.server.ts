// Sites for SEO Intelligence. Free and Starter have one site, Pro three and
// Agency ten. Every tool works on the user's active site. Server only.
import { exec, first, rows } from "./db.server";
import { planFor, type PlanId } from "../plans";
import { memberActor, requestContext } from "./request-context.server";

export class SiteError extends Error {}

export type SiteSummary = {
  id: number;
  url: string;
  gscProperty: string | null;
  createdAt: string;
};

type SiteRow = { id: number; url: string; gsc_property: string | null; created_at: Date | string };

export async function listSites(userId: number): Promise<SiteSummary[]> {
  const list = await rows<SiteRow>(
    "SELECT id, url, gsc_property, created_at FROM sites WHERE user_id = ? ORDER BY id",
    [userId],
  );
  // Clients only see the sites the owner shared with them.
  const allowed = memberActor(userId)?.allowedSites;
  return list
    .filter((s) => !allowed || allowed.includes(Number(s.id)))
    .map((s) => ({
      id: Number(s.id),
      url: s.url,
      gscProperty: s.gsc_property,
      createdAt: new Date(s.created_at).toISOString(),
    }));
}

/** The site the user is working on: the one they chose, or their first site. */
export async function activeSiteId(userId: number): Promise<number | null> {
  const chosen = requestContext()?.siteId;
  if (chosen) {
    const own = await first<{ id: number }>("SELECT id FROM sites WHERE id = ? AND user_id = ?", [
      chosen,
      userId,
    ]);
    const member = memberActor(userId);
    if (own && (!member?.allowedSites || member.allowedSites.includes(Number(own.id))))
      return Number(own.id);
  }
  const member = memberActor(userId);
  if (member) {
    // Team members and clients keep their own choice of site in their membership.
    const row = await first<{ active_site_id: number | null }>(
      "SELECT active_site_id FROM workspace_members WHERE id = ?",
      [member.memberId],
    );
    const sites = (
      await rows<{ id: number }>("SELECT id FROM sites WHERE user_id = ? ORDER BY id", [userId])
    )
      .map((r) => Number(r.id))
      .filter((id) => !member.allowedSites || member.allowedSites.includes(id));
    const chosen = row?.active_site_id ? Number(row.active_site_id) : null;
    return chosen && sites.includes(chosen) ? chosen : (sites[0] ?? null);
  }
  const row = await first<{ id: number }>(
    `SELECT s.id FROM users u JOIN sites s ON s.id = u.active_site_id AND s.user_id = u.id
      WHERE u.id = ?`,
    [userId],
  );
  if (row) return Number(row.id);
  const firstSite = await first<{ id: number }>(
    "SELECT id FROM sites WHERE user_id = ? ORDER BY id LIMIT 1",
    [userId],
  );
  return firstSite ? Number(firstSite.id) : null;
}

export async function setActiveSite(userId: number, siteId: number): Promise<void> {
  const owned = await first("SELECT id FROM sites WHERE id = ? AND user_id = ?", [siteId, userId]);
  const member = memberActor(userId);
  if (!owned || (member?.allowedSites && !member.allowedSites.includes(siteId)))
    throw new SiteError("That site is not in your account.");
  if (member) {
    await exec("UPDATE workspace_members SET active_site_id = ? WHERE id = ?", [
      siteId,
      member.memberId,
    ]);
    return;
  }
  await exec("UPDATE users SET active_site_id = ? WHERE id = ?", [siteId, userId]);
}

/** Adds a site by address (for exports) and makes it active. */
export async function addSite(userId: number, plan: PlanId, rawUrl: string): Promise<number> {
  const { normaliseSiteUrl, ReportError } = await import("./reports.server");
  let url: string;
  try {
    url = normaliseSiteUrl(rawUrl);
  } catch (error) {
    throw new SiteError(error instanceof ReportError ? error.message : "Enter a website address.");
  }
  const existing = await first<{ id: number }>(
    "SELECT id FROM sites WHERE user_id = ? AND url = ?",
    [userId, url],
  );
  if (existing) {
    await setActiveSite(userId, Number(existing.id));
    return Number(existing.id);
  }
  const { siteLimit } = await import("./addons.server");
  const limit = await siteLimit(userId, plan);
  const count = Number(
    (await first<{ n: number }>("SELECT COUNT(*) AS n FROM sites WHERE user_id = ?", [userId]))
      ?.n ?? 0,
  );
  if (count >= limit) {
    throw new SiteError(
      `Your plan includes ${limit} site${limit === 1 ? "" : "s"}. Remove one, upgrade, or add a pack of 5 sites under Plan and billing.`,
    );
  }
  const result = await exec("INSERT INTO sites (user_id, url) VALUES (?, ?)", [userId, url]);
  const id = Number(result.insertId);
  if (!(await keptWithinLimit(userId, id, limit)))
    throw new SiteError(
      `Your plan includes ${limit} site${limit === 1 ? "" : "s"}. Remove one, upgrade, or add a pack of 5 sites under Plan and billing.`,
    );
  await (await import("./activity.server")).logAction(userId, "site_added", url);
  await setActiveSite(userId, id);
  return id;
}

/**
 * Checks a site just added against the plan's limit, counting only sites added
 * before it. Requests that add sites at the same moment all pass the count
 * before any of them inserts; this keeps the earliest and removes the rest.
 */
export async function keptWithinLimit(
  userId: number,
  siteId: number,
  limit: number,
): Promise<boolean> {
  const row = await first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM sites WHERE user_id = ? AND id <= ?",
    [userId, siteId],
  );
  if (Number(row?.n ?? 0) <= limit) return true;
  await exec("DELETE FROM sites WHERE id = ? AND user_id = ?", [siteId, userId]);
  return false;
}

/** Deletes a site with its reports, tests and results. Cannot be undone. */
export async function removeSite(userId: number, siteId: number): Promise<void> {
  const result = await exec("DELETE FROM sites WHERE id = ? AND user_id = ?", [siteId, userId]);
  if (result.affectedRows === 0) throw new SiteError("That site is not in your account.");
  await exec("UPDATE users SET active_site_id = NULL WHERE id = ? AND active_site_id = ?", [
    userId,
    siteId,
  ]);
}
