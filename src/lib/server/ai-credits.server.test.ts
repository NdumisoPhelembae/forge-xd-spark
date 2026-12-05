// Integration test for AI credits: allowance before top-ups, the monthly reset,
// a top-up added to the next invoice (fake Stripe), settling it from the
// webhook, and top-ups ending with the subscription. Skipped without a database.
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
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      sent.push(
        `${init?.method ?? "GET"} ${new URL(String(input)).pathname} ${String(init?.body ?? "")}`,
      );
      return Response.json({ id: `ii_${sub}` });
    }) as typeof fetch;
    assert.equal(await credits.buyTopup(user), 2000);
    assert.match(sent[0]!, /POST \/v1\/invoiceitems/);
    assert.match(sent[0]!, /amount=2000/);
    assert.match(sent[0]!, new RegExp(`subscription=sub_${sub}`));
    await assert.rejects(credits.buyTopup(user), /waiting for its invoice/);

    // Use more than the allowance left: 140 from the allowance, the rest from the top-up.
    await database.exec("UPDATE ai_credit_state SET allowance_used = 145 WHERE user_id = ?", [
      userId,
    ]);
    assert.equal(await credits.charge(user, "brief", 0.04), 20);
    let b = await credits.balanceFor(user);
    assert.deepEqual([b.monthlyLeft, b.topup], [0, 1985]);

    // A new month restores the allowance; top-ups stay.
    await database.exec("UPDATE ai_credit_state SET month = '2000-01' WHERE user_id = ?", [userId]);
    b = await credits.balanceFor(user);
    assert.deepEqual([b.monthlyLeft, b.topup], [150, 1985]);

    // The paid invoice settles the top-up, so another can be bought.
    assert.equal(
      await credits.settleInvoice({ lines: { data: [{ invoice_item: "ii_test_1" }] } }),
      1,
    );
    assert.equal((await credits.balanceFor(user)).unpaidTopup, false);

    // Credits a feature cannot afford are refused before the AI runs.
    await database.exec(
      "UPDATE ai_credit_state SET allowance_used = 150, topup = 3 WHERE user_id = ?",
      [userId],
    );
    await assert.rejects(credits.assertCredits(user, "brief"), /up to 30 credits/);

    // When the subscription ends, top-up credits go.
    await database.exec("UPDATE ai_credit_state SET topup = 500 WHERE user_id = ?", [userId]);
    await credits.clearTopupOnEnd(userId);
    assert.equal((await credits.balanceFor(user)).topup, 0);
    const history = await credits.ledgerFor(user);
    assert.equal(history[0]?.kind, "expire");
    assert.equal(history[0]?.credits, -500);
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
