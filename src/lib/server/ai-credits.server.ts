// AI credits (rules: src/lib/ai-credits.ts). Each account has a monthly
// allowance, used first and reset on the 1st, and a top-up balance that rolls
// over and never expires. Every movement is in the ledger. A top-up is an
// add-on, not part of the subscription: the card is charged at once on its
// own invoice, and the credits are added only once that payment succeeds.
// Server only.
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

/** A top-up payment older than this without an answer no longer blocks a new one. */
const PENDING_MINUTES = 15;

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
  /** A top-up payment still being processed. */
  pendingTopup: boolean;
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
      pendingTopup: false,
      resetsOn,
    };
  await ensure(user.id);
  const s = await first<{ allowance_used: number; topup: number }>(
    "SELECT allowance_used, topup FROM ai_credit_state WHERE user_id = ?",
    [user.id],
  );
  const pending = await first<{ n: number }>(
    `SELECT COUNT(*) AS n FROM ai_credit_ledger
      WHERE user_id = ? AND kind = 'topup' AND paid = 0
        AND created_at > UTC_TIMESTAMP() - INTERVAL ${PENDING_MINUTES} MINUTE`,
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
    pendingTopup: Number(pending?.n ?? 0) > 0,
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
 * Buys a top-up: 2,000 credits for $20, charged to the card on file at once,
 * on its own invoice (not the subscription's). The credits are added only when
 * the payment succeeds; a declined card voids the invoice and adds nothing.
 * Returns the credits added, or 0 when the payment is still being confirmed
 * (the invoice.paid webhook adds them then).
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
  if (b.pendingTopup)
    throw new CreditError("Your last top-up payment is still going through. Try again shortly.");
  const { stripe, BillingError } = await import("./billing.server");
  const card = await cardOnFile(sub.subscription_id, sub.customer_id);
  if (!card) throw new CreditError("Add a card in Plan and billing before buying credits.");
  const description = `AI credits: ${TOPUP.credits.toLocaleString("en-US")}`;
  const metadata = { user_id: String(user.id), kind: "ai_credits" };
  const key = `ai-topup-${user.id}-${Date.now()}`;
  const invoice = await stripe(
    "POST",
    "/invoices",
    {
      customer: sub.customer_id,
      collection_method: "charge_automatically",
      auto_advance: "false",
      pending_invoice_items_behavior: "exclude",
      default_payment_method: card,
      description,
      metadata,
    },
    `${key}-invoice`,
  );
  const invoiceId = String(invoice["id"] ?? "");
  await stripe(
    "POST",
    "/invoiceitems",
    {
      customer: sub.customer_id,
      invoice: invoiceId,
      amount: TOPUP.usd * 100,
      currency: "usd",
      description,
      metadata,
    },
    `${key}-item`,
  );
  await exec(
    `INSERT INTO ai_credit_ledger (user_id, kind, feature, credits, invoice_item, paid, created_at)
      VALUES (?, 'topup', 'topup', ?, ?, 0, UTC_TIMESTAMP())`,
    [user.id, TOPUP.credits, invoiceId],
  );
  let paid: Record<string, unknown>;
  try {
    await stripe("POST", `/invoices/${invoiceId}/finalize`, { auto_advance: "false" });
    paid = await stripe("POST", `/invoices/${invoiceId}/pay`, { payment_method: card });
  } catch (error) {
    // Declined, or the bank wants a check we cannot do here: nothing is owed.
    await stripe("POST", `/invoices/${invoiceId}/void`).catch(() => undefined);
    await exec(
      "DELETE FROM ai_credit_ledger WHERE invoice_item = ? AND kind = 'topup' AND paid = 0",
      [invoiceId],
    );
    if (error instanceof BillingError)
      throw new CreditError(
        "The payment did not go through, so no credits were added and nothing was charged. Check your card in Plan and billing and try again.",
      );
    throw error;
  }
  return paid["status"] === "paid" ? grantTopup(invoiceId) : 0;
}

/** The subscription's card, else the customer's default card. */
async function cardOnFile(subscriptionId: string, customerId: string): Promise<string | null> {
  const { stripe } = await import("./billing.server");
  const idOf = (v: unknown): string | null =>
    typeof v === "string"
      ? v
      : v && typeof v === "object"
        ? String((v as { id?: unknown }).id ?? "") || null
        : null;
  const sub = await stripe("GET", `/subscriptions/${subscriptionId}`);
  const fromSub = idOf(sub["default_payment_method"]);
  if (fromSub) return fromSub;
  const customer = await stripe("GET", `/customers/${customerId}`);
  return idOf(
    (customer["invoice_settings"] as Record<string, unknown> | undefined)?.[
      "default_payment_method"
    ],
  );
}

/** Adds a paid top-up's credits, once, however many times it is reported paid. */
async function grantTopup(invoiceId: string): Promise<number> {
  const row = await first<{ user_id: number; credits: number }>(
    "SELECT user_id, credits FROM ai_credit_ledger WHERE invoice_item = ? AND kind = 'topup'",
    [invoiceId],
  );
  if (!row) return 0;
  const r = await exec(
    "UPDATE ai_credit_ledger SET paid = 1 WHERE invoice_item = ? AND kind = 'topup' AND paid = 0",
    [invoiceId],
  );
  if (r.affectedRows !== 1) return 0;
  await ensure(Number(row.user_id));
  await exec("UPDATE ai_credit_state SET topup = topup + ? WHERE user_id = ?", [
    Number(row.credits),
    Number(row.user_id),
  ]);
  return Number(row.credits);
}

/**
 * From the Stripe webhook: a paid top-up invoice adds its credits, if the
 * purchase did not already. Other invoices are ignored.
 */
export async function settleInvoice(invoice: Record<string, unknown>): Promise<number> {
  const id = invoice["id"];
  const meta = (invoice["metadata"] ?? {}) as Record<string, unknown>;
  if (typeof id !== "string" || meta["kind"] !== "ai_credits") return 0;
  return grantTopup(id);
}
