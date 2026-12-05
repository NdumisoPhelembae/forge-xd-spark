// Tests for Agency add-on packs: Stripe price keys, finding the plan line
// among several, what each change sends to Stripe (against a fake Stripe),
// and the limits the packs raise. Database parts are skipped without one.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const billing = await import("./billing.server");
const addons = await import("./addons.server");
const database = await import("./db.server");
const accounts = await import("./accounts.server");

const item = (id: string, key: string, quantity = 1) => ({
  id,
  quantity,
  price: { id: `price_${key}`, lookup_key: key, recurring: { interval: "month" } },
});
const AGENCY = "seo_intelligence_agency_month_usd_199";
const SITES = "seo_intelligence_addon_sites_x3_month_usd_49";
// A pack bought before 5 December 2026: 5 sites, with no size in its key.
const LEGACY_SITES = "seo_intelligence_addon_sites_month_usd_49";

describe("add-on pack prices and items", () => {
  it("keeps add-on and plan lookup keys apart", () => {
    assert.equal(billing.addonLookupKey("sites", "month"), SITES);
    assert.equal(
      billing.addonLookupKey("keywords", "year"),
      "seo_intelligence_addon_keywords_x250_year_usd_250",
    );
    assert.deepEqual(billing.addonFromLookupKey(SITES), {
      kind: "sites",
      interval: "month",
      unit: 3,
    });
    assert.deepEqual(billing.addonFromLookupKey(LEGACY_SITES), {
      kind: "sites",
      interval: "month",
      unit: 5,
    });
    assert.equal(billing.planFromLookupKey(SITES), null);
    assert.equal(billing.addonFromLookupKey(AGENCY), null);
  });

  it("finds the plan line wherever Stripe lists it, and counts packs", () => {
    const items = [item("si_sites", SITES, 2), item("si_plan", AGENCY)];
    assert.equal(billing.planItemOf(items as never)?.["id"], "si_plan");
    assert.deepEqual(billing.addonsOf(items as never), { sites: 2, keywords: 0 });
    // Each pack counts at the size it was bought at.
    const mixed = [item("a", SITES, 2), item("b", LEGACY_SITES, 1), item("p", AGENCY)];
    assert.deepEqual(billing.addonExtraOf(mixed as never), { sites: 11, keywords: 0 });
  });

  it("adds the packs to the price, monthly or yearly", () => {
    const packs = { sites: 1, keywords: 2 };
    assert.equal(billing.amountCents({ plan: "agency", interval: "month", addons: packs }), 32400);
    assert.equal(billing.amountCents({ plan: "agency", interval: "year", addons: packs }), 324000);
  });

  it("adds packs now and removes them at renewal", () => {
    const from = {
      plan: "agency" as const,
      interval: "month" as const,
      addons: { sites: 1, keywords: 0 },
    };
    const to = (sites: number) => ({
      plan: "agency" as const,
      interval: "month" as const,
      addons: { sites, keywords: 0 },
    });
    assert.equal(billing.targetTiming(from, to(2)), "now");
    assert.equal(billing.targetTiming(from, to(0)), "renewal");
    assert.equal(
      billing.targetTiming(from, {
        plan: "pro",
        interval: "month",
        addons: { sites: 0, keywords: 0 },
      }),
      "renewal",
    );
  });
});

describe("add-on packs against a fake Stripe", { skip: !hasDb }, () => {
  const realFetch = globalThis.fetch;
  after(async () => {
    globalThis.fetch = realFetch;
    await database.closeDatabase();
  });

  it("buys a pack now, raises the limits, and schedules removal for renewal", async () => {
    process.env["STRIPE_SECRET_KEY"] = "sk_test_fake";
    const sub = `addon${Date.now()}${Math.random().toString().slice(2, 6)}`;
    const userId = await accounts.upsertGoogleUser({
      sub,
      email: `${sub}@example.com`,
      name: "Addon Test",
    });
    const end = Math.floor(Date.now() / 1000) + 20 * 86400;
    let items = [item("si_plan", AGENCY)];
    const subscription = () => ({
      id: `sub_${sub}`,
      customer: `cus_${sub}`,
      status: "active",
      livemode: false,
      schedule: null,
      current_period_end: end,
      metadata: { user_id: String(userId) },
      items: { data: items },
    });
    const sent: Array<{ method: string; path: string; body: string }> = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? "GET";
      const body = String(init?.body ?? "");
      sent.push({ method, path: url.pathname, body });
      const json = (data: unknown) => Response.json(data);
      if (url.pathname === "/v1/prices" && method === "GET")
        return json({ data: [{ id: `price_${url.searchParams.get("lookup_keys[]")}` }] });
      if (url.pathname.startsWith("/v1/subscriptions/") && method === "GET")
        return json(subscription());
      if (url.pathname.startsWith("/v1/subscriptions/") && method === "POST") {
        // Apply the pack the test asks for, as Stripe would.
        if (body.includes(encodeURIComponent(`price_${SITES}`)))
          items = [item("si_plan", AGENCY), item("si_sites", SITES, 1)];
        return json(subscription());
      }
      if (url.pathname === "/v1/customers/" + `cus_${sub}`) return json({ invoice_settings: {} });
      if (url.pathname === "/v1/subscription_schedules" && method === "POST")
        return json({ id: "sched_1" });
      if (url.pathname === "/v1/subscription_schedules/sched_1" && method === "GET")
        return json({
          id: "sched_1",
          current_phase: { start_date: end - 30 * 86400, end_date: end },
        });
      if (url.pathname === "/v1/subscription_schedules/sched_1" && method === "POST")
        return json({ id: "sched_1" });
      return json({});
    }) as typeof fetch;

    await billing.applySubscription(subscription());
    assert.equal(await addons.siteLimit(userId, "agency"), 10);

    // One pack of 3 sites, now, charged for the rest of the period.
    await billing.changeToTarget(userId, {
      plan: "agency",
      interval: "month",
      addons: { sites: 1, keywords: 0 },
    });
    const update = sent.find(
      (s) => s.method === "POST" && s.path.startsWith("/v1/subscriptions/"),
    )!;
    const form = new URLSearchParams(update.body);
    assert.equal(form.get("items[0][id]"), "si_plan");
    assert.equal(form.get("items[1][price]"), `price_${SITES}`);
    assert.equal(form.get("items[1][quantity]"), "1");
    assert.equal(form.get("proration_behavior"), "always_invoice");
    assert.equal(form.get("payment_behavior"), "error_if_incomplete");
    assert.deepEqual((await billing.subscriptionFor(userId))!.addons, { sites: 1, keywords: 0 });
    assert.equal(await addons.siteLimit(userId, "agency"), 13);
    assert.equal(await addons.keywordPool(userId, "agency"), 500);
    // The pack raises the paid data cap by 20% of its price.
    assert.equal(Math.round((await addons.addonBudget(userId)) * 100) / 100, 9.8);
    assert.equal(await addons.siteLimit(userId, "pro"), 3);

    // Removing it waits for renewal: today's items, then the plan alone.
    sent.length = 0;
    await billing.changeToTarget(userId, {
      plan: "agency",
      interval: "month",
      addons: { sites: 0, keywords: 0 },
    });
    const schedule = new URLSearchParams(
      sent.find((s) => s.method === "POST" && s.path === "/v1/subscription_schedules/sched_1")!
        .body,
    );
    assert.equal(schedule.get("phases[0][items][1][price]"), `price_${SITES}`);
    assert.equal(schedule.get("phases[1][items][0][price]"), `price_${AGENCY}`);
    assert.equal(schedule.get("phases[1][items][1][price]"), null);
    const info = (await billing.subscriptionFor(userId))!;
    assert.deepEqual(info.scheduled?.addons, { sites: 0, keywords: 0 });
    // Packs stay until the renewal date.
    assert.equal(await addons.siteLimit(userId, "agency"), 13);

    // A pack bought at the old size keeps 5 sites.
    items = [item("si_plan", AGENCY), item("si_old", LEGACY_SITES, 1)];
    await billing.applySubscription(subscription());
    assert.equal(await addons.siteLimit(userId, "agency"), 15);
    delete process.env["STRIPE_SECRET_KEY"];
  });
});
