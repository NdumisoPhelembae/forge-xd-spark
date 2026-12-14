// Integration test for AI credits: allowance before top-ups, the monthly reset,
// a top-up charged at once on its own invoice (fake Stripe), a declined card
// adding nothing, a lost answer checked with Stripe, a pending payment settled
// once by a checked webhook, refunds and disputes taking credits back, and
// top-up credits staying when the subscription ends. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const credits = await import("./ai-credits.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

type FakeInvoice = { status: string; customer: string; amount: number };

/** A small stand-in for Stripe's API, enough for top-ups, refunds and disputes. */
function fakeStripe(sub: string) {
  const state = {
    sent: [] as string[],
    payAs: "paid" as "paid" | "open" | "declined" | "charged_then_lost" | "unreachable",
    invoices: new Map<string, FakeInvoice>(),
    charges: new Map<string, { invoice: string; amount: number; amount_refunded: number }>(),
    disputes: new Map<string, { status: string }>(),
  };
  let n = 0;
  const view = (id: string) => {
    const i = state.invoices.get(id)!;
    return {
      id,
      status: i.status,
      customer: i.customer,
      currency: "usd",
      amount_paid: i.status === "paid" ? i.amount : 0,
    };
  };
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const path = new URL(String(input)).pathname;
    state.sent.push(`${method} ${path} ${String(init?.body ?? "")}`);
    const fail = () =>
      Response.json({ error: { type: "api_error", message: "fail" } }, { status: 500 });
    if (path.startsWith("/v1/subscriptions/"))
      return Response.json({ id: `sub_${sub}`, default_payment_method: "pm_card" });
    if (path === "/v1/invoices" && method === "POST") {
      const id = `in_${sub}_${++n}`;
      state.invoices.set(id, { status: "draft", customer: `cus_${sub}`, amount: 2000 });
      return Response.json({ id });
    }
    const inv = path.match(/^\/v1\/invoices\/([^/]+)(?:\/(\w+))?$/);
    if (inv) {
      const [, id, action] = inv as unknown as [string, string, string | undefined];
      const i = state.invoices.get(id)!;
      if (state.payAs === "unreachable" && action !== "finalize")
        throw new TypeError("fetch failed");
      if (!action) return Response.json(view(id));
      if (action === "finalize") i.status = "open";
      if (action === "void") i.status = "void";
      if (action === "pay") {
        if (state.payAs === "declined")
          return Response.json(
            { error: { type: "card_error", message: "declined" } },
            { status: 402 },
          );
        if (state.payAs === "charged_then_lost") {
          i.status = "paid";
          return fail();
        }
        if (state.payAs === "paid") i.status = "paid";
      }
      return Response.json(view(id));
    }
    const ch = path.match(/^\/v1\/charges\/(.+)$/);
    if (ch) return Response.json({ id: ch[1], ...state.charges.get(ch[1]!) });
    const dp = path.match(/^\/v1\/disputes\/(.+)$/);
    if (dp) return Response.json({ id: dp[1], ...state.disputes.get(dp[1]!) });
    return Response.json({ id: "ok" });
  }) as typeof fetch;
  return state;
}

describe("AI credits", { skip: !hasDb }, () => {
  const realFetch = globalThis.fetch;
  after(async () => {
    globalThis.fetch = realFetch;
    await database.closeDatabase();
  });

  it("spends the monthly allowance first, then top-ups, and settles top-ups when paid", async () => {
    const sub = `cr${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "C" });
    const user = { id: userId, plan: "starter" as const };

    const start = await credits.balanceFor(user);
    assert.deepEqual([start.monthly, start.monthlyLeft, start.topup], [150, 150, 0]);

    // 0.02 of AI is 10 credits, from the allowance.
    assert.equal(await credits.charge(user, "ask", 0.02), 10);
    assert.equal((await credits.balanceFor(user)).monthlyLeft, 140);

    // No subscription: no top-up.
    await assert.rejects(credits.buyTopup(user), /active subscription/);
    await database.exec(
      `INSERT INTO subscriptions (user_id, provider, subscription_id, customer_id, plan, billing_interval, status, livemode)
        VALUES (?, 'stripe', ?, ?, 'starter', 'month', 'active', 0)`,
      [userId, `sub_${sub}`, `cus_${sub}`],
    );
    process.env["STRIPE_SECRET_KEY"] = "sk_test_fake";
    const stripe = fakeStripe(sub);
    const sent = stripe.sent;

    // Paid at once: credits added, on its own invoice, nothing on the subscription.
    assert.equal(await credits.buyTopup(user), 2000);
    assert.equal((await credits.balanceFor(user)).topup, 2000);
    const invoiceCall = sent.find((l) => l.startsWith("POST /v1/invoices "))!;
    assert.match(invoiceCall, /pending_invoice_items_behavior=exclude/);
    assert.match(invoiceCall, /default_payment_method=pm_card/);
    assert.doesNotMatch(invoiceCall, /subscription=/);
    const itemCall = sent.find((l) => l.startsWith("POST /v1/invoiceitems"))!;
    assert.match(itemCall, /amount=2000/);
    assert.match(itemCall, new RegExp(`invoice=in_${sub}_1`));
    assert.doesNotMatch(itemCall, /subscription=/);
    // The webhook for the same invoice adds nothing more.
    assert.equal(
      await credits.settleInvoice({ id: `in_${sub}_1`, metadata: { kind: "ai_credits" } }),
      0,
    );

    // Declined: the invoice is voided and no credits are added.
    stripe.payAs = "declined";
    sent.length = 0;
    await assert.rejects(credits.buyTopup(user), /did not go through/);
    assert.equal(stripe.invoices.get(`in_${sub}_2`)?.status, "void");
    assert.equal((await credits.balanceFor(user)).topup, 2000);
    assert.equal((await credits.balanceFor(user)).pendingTopup, false);

    // The card was charged but the answer was lost: Stripe is asked, credits added.
    stripe.payAs = "charged_then_lost";
    assert.equal(await credits.buyTopup(user), 2000);
    assert.equal(stripe.invoices.get(`in_${sub}_3`)?.status, "paid");
    assert.equal((await credits.balanceFor(user)).topup, 4000);

    // Still confirming: nothing yet, another buy is held.
    stripe.payAs = "open";
    assert.equal(await credits.buyTopup(user), 0);
    assert.equal((await credits.balanceFor(user)).pendingTopup, true);
    await assert.rejects(credits.buyTopup(user), /still going through/);
    // A webhook saying "paid" adds nothing while Stripe's own copy is unpaid.
    assert.equal(
      await credits.settleInvoice({
        id: `in_${sub}_4`,
        status: "paid",
        metadata: { kind: "ai_credits" },
      }),
      0,
    );
    // Once Stripe's copy is paid, the webhook adds it, once.
    stripe.invoices.get(`in_${sub}_4`)!.status = "paid";
    assert.equal(
      await credits.settleInvoice({ id: `in_${sub}_4`, metadata: { kind: "ai_credits" } }),
      2000,
    );
    assert.equal(
      await credits.settleInvoice({ id: `in_${sub}_4`, metadata: { kind: "ai_credits" } }),
      0,
    );
    assert.equal(await credits.settleInvoice({ id: `in_${sub}_9`, metadata: {} }), 0);
    // Paid by another customer, or for less: never added.
    stripe.payAs = "open";
    await database.exec(
      "UPDATE ai_credit_ledger SET created_at = created_at - INTERVAL 1 HOUR WHERE user_id = ?",
      [userId],
    );
    assert.equal(await credits.buyTopup(user), 0);
    Object.assign(stripe.invoices.get(`in_${sub}_5`)!, { status: "paid", customer: "cus_other" });
    assert.equal(
      await credits.settleInvoice({ id: `in_${sub}_5`, metadata: { kind: "ai_credits" } }),
      0,
    );
    Object.assign(stripe.invoices.get(`in_${sub}_5`)!, { customer: `cus_${sub}`, amount: 500 });
    assert.equal(
      await credits.settleInvoice({ id: `in_${sub}_5`, metadata: { kind: "ai_credits" } }),
      0,
    );
    await database.exec(
      "UPDATE ai_credit_ledger SET created_at = created_at - INTERVAL 1 HOUR WHERE user_id = ?",
      [userId],
    );

    // Stripe cannot be reached at all: the purchase record is kept for the webhook.
    stripe.payAs = "unreachable";
    await assert.rejects(credits.buyTopup(user), /could not confirm/);
    assert.equal((await credits.balanceFor(user)).pendingTopup, true);
    let b = await credits.balanceFor(user);
    assert.equal(b.topup, 6000);
    await database.exec(
      "UPDATE ai_credit_ledger SET created_at = created_at - INTERVAL 1 HOUR WHERE user_id = ?",
      [userId],
    );
    await database.exec("UPDATE ai_credit_state SET topup = 2000 WHERE user_id = ?", [userId]);

    // Use more than the allowance left: 140 from the allowance, the rest from the top-up.
    await database.exec("UPDATE ai_credit_state SET allowance_used = 145 WHERE user_id = ?", [
      userId,
    ]);
    assert.equal(await credits.charge(user, "brief", 0.04), 20);
    b = await credits.balanceFor(user);
    assert.deepEqual([b.monthlyLeft, b.topup], [0, 1985]);

    // A new month restores the allowance; top-ups stay.
    await database.exec("UPDATE ai_credit_state SET month = '2000-01' WHERE user_id = ?", [userId]);
    b = await credits.balanceFor(user);
    assert.deepEqual([b.monthlyLeft, b.topup], [150, 1985]);

    // Credits a feature cannot afford are refused before the AI runs.
    await database.exec(
      "UPDATE ai_credit_state SET allowance_used = 150, topup = 3 WHERE user_id = ?",
      [userId],
    );
    await assert.rejects(credits.assertCredits(user, "brief"), /up to 30 credits/);

    // Top-up credits never expire, even after the subscription ends.
    await database.exec("UPDATE ai_credit_state SET topup = 500 WHERE user_id = ?", [userId]);
    await database.exec("UPDATE subscriptions SET status = 'canceled' WHERE user_id = ?", [userId]);
    assert.equal((await credits.balanceFor(user)).topup, 500);
    delete process.env["STRIPE_SECRET_KEY"];
  });

  it("takes back top-up credits after a refund or a dispute, and pauses top-ups on a dispute", async () => {
    const sub = `cd${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "D" });
    const user = { id: userId, plan: "pro" as const };
    await database.exec(
      `INSERT INTO subscriptions (user_id, provider, subscription_id, customer_id, plan, billing_interval, status, livemode)
        VALUES (?, 'stripe', ?, ?, 'pro', 'month', 'active', 0)`,
      [userId, `sub_${sub}`, `cus_${sub}`],
    );
    process.env["STRIPE_SECRET_KEY"] = "sk_test_fake";
    const stripe = fakeStripe(sub);
    assert.equal(await credits.buyTopup(user), 2000);
    assert.equal(await credits.buyTopup(user), 2000);
    const balance = async () => (await credits.balanceFor(user)).topup;

    // Half of the first top-up refunded: 1,000 taken back; reported again, nothing more.
    stripe.charges.set("ch_1", { invoice: `in_${sub}_1`, amount: 2000, amount_refunded: 1000 });
    assert.equal(await credits.topupRefunded({ id: "ch_1" }), 1000);
    assert.equal(await credits.topupRefunded({ id: "ch_1" }), 0);
    assert.equal(await balance(), 3000);
    // The rest refunded later: the other 1,000.
    stripe.charges.get("ch_1")!.amount_refunded = 2000;
    assert.equal(await credits.topupRefunded({ id: "ch_1" }), 1000);
    assert.equal(await balance(), 2000);
    // A charge that is not a top-up is ignored.
    stripe.charges.set("ch_x", { invoice: "in_subscription", amount: 5900, amount_refunded: 5900 });
    assert.equal(await credits.topupRefunded({ id: "ch_x" }), 0);

    // A dispute on the second top-up: its credits go and top-ups pause.
    await database.exec("UPDATE ai_credit_state SET topup = 1500 WHERE user_id = ?", [userId]);
    stripe.charges.set("ch_2", { invoice: `in_${sub}_2`, amount: 2000, amount_refunded: 0 });
    stripe.disputes.set("dp_1", { status: "needs_response" });
    assert.equal(await credits.topupDisputed({ id: "dp_1", charge: "ch_2" }), true);
    let b = await credits.balanceFor(user);
    assert.deepEqual([b.topup, b.topupBlocked, b.monthly], [0, true, 400]);
    await assert.rejects(credits.buyTopup(user), /paused/);
    const history = await credits.ledgerFor(user);
    assert.equal(history[0]?.kind, "clawback");
    assert.equal(history[0]?.credits, -1500);

    // Won: top-ups open again (the credits stay gone; the money came back to us).
    stripe.disputes.set("dp_1", { status: "won" });
    await credits.topupDisputed({ id: "dp_1", charge: "ch_2" });
    assert.equal((await credits.balanceFor(user)).topupBlocked, false);
    // Lost: paused until ForgeXD clears it.
    stripe.disputes.set("dp_1", { status: "lost" });
    await credits.topupDisputed({ id: "dp_1", charge: "ch_2" });
    b = await credits.balanceFor(user);
    assert.deepEqual([b.topupBlocked, b.topup], [true, 0]);
    delete process.env["STRIPE_SECRET_KEY"];
  });

  it("holds the ceiling so parallel uses cannot spend more than the balance", async () => {
    const sub = `cp${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "P" });
    const user = { id: userId, plan: "starter" as const };
    await credits.balanceFor(user);
    // Exactly one "ask" ceiling (15) left.
    await database.exec("UPDATE ai_credit_state SET allowance_used = 135 WHERE user_id = ?", [
      userId,
    ]);
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => credits.assertCredits(user, "ask")),
    );
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    await assert.rejects(credits.assertCredits(user, "ask"), /still running/);
    // Charging the use releases its hold, so the next use is judged on the real balance.
    await credits.charge(user, "ask", 0.001);
    await assert.rejects(
      credits.assertCredits(user, "ask"),
      /up to 15 credits and you have 1[0-4] left/,
    );
  });

  it("has no credits on Free", async () => {
    const sub = `cf${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "F" });
    const b = await credits.balanceFor({ id: userId, plan: "free" });
    assert.equal(b.available, false);
    await assert.rejects(credits.assertCredits({ id: userId, plan: "free" }, "ask"), /paid plans/);
  });
});
