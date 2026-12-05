// AI credits (rules: src/lib/ai-credits.ts). Each account has a monthly
// allowance, used first and reset on the 1st, and a top-up balance that rolls
// over while the subscription is active. Every movement is in the ledger.
// Top-ups go on the subscription's next invoice (no separate card charge);
// only one unpaid top-up at a time. Server only.
import { exec, first, rows } from "./db.server";
import { planFor, type PlanId } from "../plans";
import {
  aiAvailable,
  creditsFor,
  FEATURE_CEILING,
  MONTHLY_CREDITS,
  TOPUP,
  type AiFeature,
} from "../ai-credits";

export class CreditError extends Error {}

type User = { id: number; plan: PlanId };

const month = () => new Date().toISOString().slice(0, 7);

/** Makes sure the account has a row, and starts the month's allowance afresh on a new month. */
async function ensure(userId: number): Promise<void> {
  const m = month();
  await exec(
    `INSERT INTO ai_credit_state (user_id, month, allowance_used, topup) VALUES (?, ?, 0, 0)
      ON DUPLICATE KEY UPDATE allowance_used = IF(month = VALUES(month), allowance_used, 0),
        month = VALUES(month)`,
    [userId, m],
  );
}

export type Balance = {
  available: boolean;
  monthly: number;
  monthlyLeft: number;
  topup: number;
  total: number;
  /** A top-up waiting for its invoice to be paid. */
  unpaidTopup: boolean;
  resetsOn: string;
};

export async function balanceFor(user: User): Promise<Balance> {
  const plan = planFor(user.plan).id;
  const monthly = MONTHLY_CREDITS[plan];
  const next = new Date();
  next.setUTCMonth(next.getUTCMonth() + 1, 1);
  const resetsOn = next.toISOString().slice(0, 10);
  if (!aiAvailable(plan))
    return {
      available: false,
      monthly: 0,
      monthlyLeft: 0,
      topup: 0,
      total: 0,
      unpaidTopup: false,
      resetsOn,
    };
  await ensure(user.id);
  const s = await first<{ allowance_used: number; topup: number }>(
    "SELECT allowance_used, topup FROM ai_credit_state WHERE user_id = ?",
    [user.id],
  );
  const unpaid = await first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM ai_credit_ledger WHERE user_id = ? AND kind = 'topup' AND paid = 0",
    [user.id],
  );
  const monthlyLeft = Math.max(0, monthly - Number(s?.allowance_used ?? 0));
  const topup = Math.max(0, Number(s?.topup ?? 0));
  return {
    available: true,
    monthly,
    monthlyLeft,
    topup,
    total: monthlyLeft + topup,
    unpaidTopup: Number(unpaid?.n ?? 0) > 0,
    resetsOn,
  };
}

/** Throws when the account cannot afford the most a use of this feature can cost. */
export async function assertCredits(user: User, feature: AiFeature): Promise<void> {
  const b = await balanceFor(user);
  if (!b.available) throw new CreditError("AI features are on paid plans.");
  if (b.total < FEATURE_CEILING[feature])
    throw new CreditError(
      `This needs up to ${FEATURE_CEILING[feature]} credits and you have ${b.total} left. Top up in Plan and billing, or wait for your monthly credits on ${b.resetsOn}.`,
    );
}

/**
 * Charges the credits a use actually cost: from the monthly allowance first,
 * then the top-up balance, never below zero. Returns the credits charged.
 */
export async function charge(
  user: User,
  feature: AiFeature,
  costUsd: number,
  meta: { siteId?: number | null; tokensIn?: number; tokensOut?: number } = {},
): Promise<number> {
  const credits = Math.min(creditsFor(costUsd), FEATURE_CEILING[feature]);
  const monthly = MONTHLY_CREDITS[planFor(user.plan).id];
  await ensure(user.id);
  // Top-up first in the SET list, so it reads the allowance before it changes.
  await exec(
    `UPDATE ai_credit_state
        SET topup = GREATEST(topup - GREATEST(? - GREATEST(? - allowance_used, 0), 0), 0),
            allowance_used = allowance_used + LEAST(?, GREATEST(? - allowance_used, 0))
      WHERE user_id = ?`,
    [credits, monthly, credits, monthly, user.id],
  );
  await exec(
    `INSERT INTO ai_credit_ledger (user_id, site_id, kind, feature, credits, cost_usd, tokens_in, tokens_out, created_at)
      VALUES (?, ?, 'use', ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
    [
      user.id,
      meta.siteId ?? null,
      feature,
      -credits,
      costUsd,
      meta.tokensIn ?? 0,
      meta.tokensOut ?? 0,
    ],
  );
  return credits;
}

/** Usage history, newest first. */
export async function ledgerFor(
  user: User,
  limit = 30,
): Promise<
  Array<{ when: string; kind: string; feature: string; credits: number; paid: boolean | null }>
> {
  return (
    await rows<{
      created_at: Date | string;
      kind: string;
      feature: string;
      credits: number;
      paid: number | null;
    }>(
      `SELECT created_at, kind, feature, credits, paid FROM ai_credit_ledger
        WHERE user_id = ? ORDER BY id DESC LIMIT ${Math.max(1, Math.min(200, Math.floor(limit)))}`,
      [user.id],
    )
  ).map((r) => ({
    when: new Date(r.created_at).toISOString(),
    kind: r.kind,
    feature: r.feature,
    credits: Number(r.credits),
    paid: r.paid === null ? null : Boolean(r.paid),
  }));
}

/**
 * Buys a top-up: 2,000 credits for $20, added to the subscription's next
 * invoice. The credits can be used straight away. One unpaid top-up at a time.
 */
export async function buyTopup(user: User): Promise<number> {
  if (!aiAvailable(planFor(user.plan).id)) throw new CreditError("AI features are on paid plans.");
  const sub = await first<{ subscription_id: string; customer_id: string; status: string }>(
    "SELECT subscription_id, customer_id, status FROM subscriptions WHERE user_id = ?",
    [user.id],
  );
  if (!sub || !["active", "trialing"].includes(sub.status))
    throw new CreditError("Top-ups need an active subscription.");
  const b = await balanceFor(user);
  if (b.unpaidTopup)
    throw new CreditError(
      "Your last top-up is waiting for its invoice to be paid. You can buy another once it is.",
    );
  const { stripe } = await import("./billing.server");
  const item = await stripe(
    "POST",
    "/invoiceitems",
    {
      customer: sub.customer_id,
      subscription: sub.subscription_id,
      amount: TOPUP.usd * 100,
      currency: "usd",
      description: `AI credits: ${TOPUP.credits.toLocaleString("en-US")}`,
      metadata: { user_id: String(user.id), kind: "ai_credits" },
    },
    `ai-topup-${user.id}-${Date.now()}`,
  );
  await ensure(user.id);
  await exec("UPDATE ai_credit_state SET topup = topup + ? WHERE user_id = ?", [
    TOPUP.credits,
    user.id,
  ]);
  await exec(
    `INSERT INTO ai_credit_ledger (user_id, kind, feature, credits, invoice_item, paid, created_at)
      VALUES (?, 'topup', 'topup', ?, ?, 0, UTC_TIMESTAMP())`,
    [user.id, TOPUP.credits, String(item["id"] ?? "")],
  );
  return TOPUP.credits;
}

/** From the Stripe webhook: a paid invoice settles the top-ups it carried. */
export async function settleInvoice(invoice: Record<string, unknown>): Promise<number> {
  const lines = ((invoice["lines"] as { data?: unknown[] } | undefined)?.data ?? []) as Array<
    Record<string, unknown>
  >;
  // Older Stripe API versions put the item on the line; newer ones under parent.
  const itemOf = (line: Record<string, unknown>): string | null => {
    if (typeof line["invoice_item"] === "string") return line["invoice_item"];
    const parent = (line["parent"] ?? {}) as Record<string, unknown>;
    const details = (parent["invoice_item_details"] ?? {}) as Record<string, unknown>;
    return typeof details["invoice_item"] === "string" ? details["invoice_item"] : null;
  };
  let n = 0;
  for (const id of lines.map(itemOf).filter((v): v is string => Boolean(v))) {
    const r = await exec(
      "UPDATE ai_credit_ledger SET paid = 1 WHERE invoice_item = ? AND kind = 'topup'",
      [id],
    );
    n += r.affectedRows;
  }
  return n;
}

/**
 * Top-up credits only roll over while the subscription is active: when it
 * ends, the balance goes (Ndumiso, 5 December 2026).
 */
export async function clearTopupOnEnd(userId: number): Promise<void> {
  const s = await first<{ topup: number }>("SELECT topup FROM ai_credit_state WHERE user_id = ?", [
    userId,
  ]);
  if (!s || Number(s.topup) <= 0) return;
  await exec("UPDATE ai_credit_state SET topup = 0 WHERE user_id = ?", [userId]);
  await exec(
    `INSERT INTO ai_credit_ledger (user_id, kind, feature, credits, created_at)
      VALUES (?, 'expire', 'topup', ?, UTC_TIMESTAMP())`,
    [userId, -Number(s.topup)],
  );
}
