// Integration test for AI credits: allowance before top-ups, the monthly reset,
// a top-up charged at once on its own invoice (fake Stripe), a declined card
// adding nothing, a pending payment settled once by the webhook, and top-up
// credits staying when the subscription ends. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const credits = await import("./ai-credits.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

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
    const sent: string[] = [];
    let payAs: "paid" | "open" | "declined" = "paid";
    let n = 0;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      sent.push(`${init?.method ?? "GET"} ${path} ${String(init?.body ?? "")}`);
      if (path.startsWith("/v1/subscriptions/"))
        return Response.json({ id: `sub_${sub}`, default_payment_method: "pm_card" });
      if (path === "/v1/invoices") return Response.json({ id: `in_${sub}_${++n}` });
      if (path.endsWith("/pay")) {
        if (payAs === "declined")
          return Response.json(
            { error: { type: "card_error", message: "declined" } },
            { status: 402 },
          );
        return Response.json({ status: payAs });
      }
      return Response.json({ id: "ok" });
    }) as typeof fetch;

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
    payAs = "declined";
    sent.length = 0;
    await assert.rejects(credits.buyTopup(user), /did not go through/);
    assert.ok(sent.some((l) => l.startsWith(`POST /v1/invoices/in_${sub}_2/void`)));
    assert.equal((await credits.balanceFor(user)).topup, 2000);
    assert.equal((await credits.balanceFor(user)).pendingTopup, false);

    // Still confirming: nothing yet, another buy is held, the webhook adds it once.
    payAs = "open";
    assert.equal(await credits.buyTopup(user), 0);
    assert.equal((await credits.balanceFor(user)).pendingTopup, true);
    await assert.rejects(credits.buyTopup(user), /still going through/);
    assert.equal(
      await credits.settleInvoice({ id: `in_${sub}_3`, metadata: { kind: "ai_credits" } }),
      2000,
    );
    assert.equal(
      await credits.settleInvoice({ id: `in_${sub}_3`, metadata: { kind: "ai_credits" } }),
      0,
    );
    assert.equal(await credits.settleInvoice({ id: `in_${sub}_9`, metadata: {} }), 0);
    let b = await credits.balanceFor(user);
    assert.deepEqual([b.topup, b.pendingTopup], [4000, false]);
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

  it("has no credits on Free", async () => {
    const sub = `cf${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "F" });
    const b = await credits.balanceFor({ id: userId, plan: "free" });
    assert.equal(b.available, false);
    await assert.rejects(credits.assertCredits({ id: userId, plan: "free" }, "ask"), /paid plans/);
  });
});
