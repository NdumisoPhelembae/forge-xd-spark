// Add-on packs (Agency): extra sites and extra competitor keywords bought on
// top of the plan. The packs are read from the account's subscription, which
// the Stripe webhook keeps in step. Server only.
import { first, rows } from "./db.server";
import { ADDONS, NO_ADDONS, addonsAllowed, planFor, type Addons, type PlanId } from "../plans";

/** Statuses where the paid plan, and so its packs, applies. */
const ACTIVE = new Set(["active", "trialing", "past_due"]);

export async function addonsFor(userId: number, plan: PlanId): Promise<Addons> {
  if (!addonsAllowed(plan)) return { ...NO_ADDONS };
  const row = await first<{ status: string; addon_sites: number; addon_keywords: number }>(
    "SELECT status, addon_sites, addon_keywords FROM subscriptions WHERE user_id = ?",
    [userId],
  );
  if (!row || !ACTIVE.has(row.status)) return { ...NO_ADDONS };
  return { sites: Number(row.addon_sites ?? 0), keywords: Number(row.addon_keywords ?? 0) };
}

/** Sites the account may hold: the plan's, plus 5 per pack. */
export async function siteLimit(userId: number, plan: PlanId): Promise<number> {
  const packs = await addonsFor(userId, plan);
  return planFor(plan).limits.sites + packs.sites * ADDONS.sites.unit;
}

/** Competitor keywords across the account: the plan's pool, plus 500 per pack. */
export async function keywordPool(userId: number, plan: PlanId): Promise<number> {
  const packs = await addonsFor(userId, plan);
  return planFor(plan).limits.competitorKeywords + packs.keywords * ADDONS.keywords.unit;
}

/** What the account uses now, to stop a pack being removed while it is still needed. */
export async function usage(userId: number): Promise<{ sites: number; keywords: number }> {
  const [s] = await rows<{ n: number }>("SELECT COUNT(*) AS n FROM sites WHERE user_id = ?", [
    userId,
  ]);
  const [k] = await rows<{ n: number }>(
    "SELECT COUNT(*) AS n FROM matrix_keywords WHERE user_id = ?",
    [userId],
  );
  return { sites: Number(s?.n ?? 0), keywords: Number(k?.n ?? 0) };
}
