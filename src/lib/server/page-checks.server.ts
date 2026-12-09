// Page checks, stored per site. Server only. Logic: src/lib/page-checks.ts.
import { exec, first, rows } from "./db.server";
import { activeSiteId } from "./sites.server";
import { cleanPending, type PageCheckFix } from "../page-checks";
import type { PlanId } from "../plans";

type User = { id: number; plan: PlanId };

export type PageCheck = {
  id: number;
  url: string;
  keyphrase: string;
  score: number;
  band: string;
  fixes: PageCheckFix[];
  source: string;
  checkedAt: string;
};

export type ClaimResult =
  | { saved: true; siteId: number; addedSite: boolean }
  | { saved: false; reason: "invalid" | "other_site" };

/**
 * Saves a free audit run before signing up. It goes to the user's site with
 * the same address; a brand new account with no site gets that site added.
 * An audit of some other site is not saved, so nothing appears unasked.
 */
export async function claimFreeAudit(user: User, raw: unknown): Promise<ClaimResult> {
  const audit = cleanPending(raw);
  if (!audit) return { saved: false, reason: "invalid" };
  const { normaliseSiteUrl } = await import("./reports.server");
  let host: string;
  try {
    host = normaliseSiteUrl(audit.url);
  } catch {
    return { saved: false, reason: "invalid" };
  }
  let site = await first<{ id: number }>("SELECT id FROM sites WHERE user_id = ? AND url = ?", [
    user.id,
    host,
  ]);
  let addedSite = false;
  if (!site) {
    const count = await first<{ n: number }>("SELECT COUNT(*) AS n FROM sites WHERE user_id = ?", [
      user.id,
    ]);
    if (Number(count?.n ?? 0) > 0) return { saved: false, reason: "other_site" };
    const { addSite } = await import("./sites.server");
    site = { id: await addSite(user.id, user.plan, host) };
    addedSite = true;
  }
  const siteId = Number(site.id);
  // The same audit claimed twice (two tabs, a reload) is kept once.
  const seen = await first(
    "SELECT id FROM page_checks WHERE site_id = ? AND url = ? AND keyphrase = ? AND checked_at = ?",
    [siteId, audit.url, audit.keyphrase, audit.checkedAt.slice(0, 19).replace("T", " ")],
  );
  if (!seen)
    await exec(
      `INSERT INTO page_checks (site_id, url, keyphrase, score, band, fixes, source, checked_at)
       VALUES (?, ?, ?, ?, ?, ?, 'free_audit', ?)`,
      [
        siteId,
        audit.url,
        audit.keyphrase,
        audit.score,
        audit.band,
        JSON.stringify(audit.fixes),
        audit.checkedAt.slice(0, 19).replace("T", " "),
      ],
    );
  return { saved: true, siteId, addedSite };
}

/** The active site's latest page checks, newest first. */
export async function pageChecksFor(user: { id: number }): Promise<PageCheck[]> {
  const siteId = await activeSiteId(user.id);
  if (!siteId) return [];
  const list = await rows<{
    id: number;
    url: string;
    keyphrase: string;
    score: number;
    band: string;
    fixes: string;
    source: string;
    checked_at: Date | string;
  }>(
    "SELECT id, url, keyphrase, score, band, fixes, source, checked_at FROM page_checks WHERE site_id = ? ORDER BY checked_at DESC, id DESC LIMIT 10",
    [siteId],
  );
  return list.map((r) => {
    let fixes: PageCheckFix[] = [];
    try {
      fixes = JSON.parse(r.fixes) as PageCheckFix[];
    } catch {
      fixes = [];
    }
    return {
      id: Number(r.id),
      url: r.url,
      keyphrase: r.keyphrase,
      score: Number(r.score),
      band: r.band,
      fixes,
      source: r.source,
      checkedAt: new Date(r.checked_at).toISOString(),
    };
  });
}
