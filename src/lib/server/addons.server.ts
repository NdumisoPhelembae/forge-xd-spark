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

/**
 * Extra sites and keywords from packs, each pack at the size it was bought at
 * (stored by the Stripe webhook). Older rows without the stored total use the
 * current pack size.
 */
async function extraFor(userId: number, plan: PlanId): Promise<Addons> {
  if (!addonsAllowed(plan)) return { ...NO_ADDONS };
  const row = await first<{
    status: string;
    addon_sites: number;
    addon_keywords: number;
    addon_sites_extra: number | null;
    addon_keywords_extra: number | null;
  }>(
    "SELECT status, addon_sites, addon_keywords, addon_sites_extra, addon_keywords_extra FROM subscriptions WHERE user_id = ?",
    [userId],
  );
  if (!row || !ACTIVE.has(row.status)) return { ...NO_ADDONS };
  return {
    sites: Number(row.addon_sites_extra ?? Number(row.addon_sites ?? 0) * ADDONS.sites.unit),
    keywords: Number(
      row.addon_keywords_extra ?? Number(row.addon_keywords ?? 0) * ADDONS.keywords.unit,
    ),
  };
}

/** Sites the account may hold: the plan's, plus the packs'. */
export async function siteLimit(userId: number, plan: PlanId): Promise<number> {
  return planFor(plan).limits.sites + (await extraFor(userId, plan)).sites;
}

/** Competitor keywords across the account: the plan's pool, plus the packs'. */
export async function keywordPool(userId: number, plan: PlanId): Promise<number> {
  return planFor(plan).limits.competitorKeywords + (await extraFor(userId, plan)).keywords;
}

/** What the account's packs add to its monthly paid data cap: 20% of their price. */
export async function addonBudget(userId: number): Promise<number> {
  const row = await first<{
    plan: string;
    billing_interval: string;
    status: string;
    addon_sites: number;
    addon_keywords: number;
  }>(
    "SELECT plan, billing_interval, status, addon_sites, addon_keywords FROM subscriptions WHERE user_id = ?",
    [userId],
  );
  if (!row || !ACTIVE.has(row.status) || !addonsAllowed(planFor(row.plan).id)) return 0;
  return (
    Number(row.addon_sites ?? 0) * ADDONS.sites.monthlyUsd * 0.2 +
    Number(row.addon_keywords ?? 0) * ADDONS.keywords.monthlyUsd * 0.2
  );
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
