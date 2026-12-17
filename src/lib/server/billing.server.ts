// Stripe billing for SEO Intelligence: checkout, the customer portal and the
// webhook that keeps each user's plan in step with their subscription.
// Talks to the Stripe API directly (no SDK). Server only.
import { createHmac, timingSafeEqual } from "node:crypto";
import { exec, first } from "./db.server";
import {
  LEGACY_ADDON_UNIT,
  ADDONS,
  NO_ADDONS,
  PLANS,
  addonsAllowed,
  isPlanId,
  type AddonId,
  type Addons,
  type PlanId,
} from "../plans";

export type Interval = "month" | "year";
export type PaidPlan = "starter" | "pro" | "agency";

export const PAID_PLANS: PaidPlan[] = ["starter", "pro", "agency"];
const API = "https://api.stripe.com/v1";

export class BillingError extends Error {}

export function stripeConfigured(): boolean {
  return Boolean(process.env["STRIPE_SECRET_KEY"]?.trim());
}

export function stripeMode(): "test" | "live" | null {
  const key = process.env["STRIPE_SECRET_KEY"]?.trim() ?? "";
  if (key.startsWith("sk_test_") || key.startsWith("rk_test_")) return "test";
  if (key.startsWith("sk_live_") || key.startsWith("rk_live_")) return "live";
  return null;
}

/**
 * While Stripe runs on test keys, only these accounts may check out, so a
 * stranger cannot unlock a paid plan with a test card. Set BILLING_TEST_EMAILS
 * (comma separated) to change the list. Live keys open billing to everyone.
 */
export const OWNER_EMAILS = [
  "maphangandumiso@gmail.com",
  "hello@forgexd.studio",
  "hello@forgexd.co.za",
];

export function canPurchase(email: string): boolean {
  if (stripeMode() !== "test") return stripeConfigured();
  const configured = (process.env["BILLING_TEST_EMAILS"] ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const allowed = configured.length ? configured : OWNER_EMAILS;
  return allowed.includes(email.trim().toLowerCase());
}

export function isPaidPlan(value: unknown): value is PaidPlan {
  return typeof value === "string" && (PAID_PLANS as string[]).includes(value);
}

/** Stripe expects form encoding with bracketed keys for nested values. */
export function formEncode(data: Record<string, unknown>, prefix = ""): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (Array.isArray(value)) {
      value.forEach((item, i) => {
        if (item && typeof item === "object") {
          parts.push(formEncode(item as Record<string, unknown>, `${name}[${i}]`));
        } else
          parts.push(`${encodeURIComponent(`${name}[${i}]`)}=${encodeURIComponent(String(item))}`);
      });
    } else if (typeof value === "object") {
      parts.push(formEncode(value as Record<string, unknown>, name));
    } else {
      parts.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts.filter(Boolean).join("&");
}

type StripeObject = Record<string, unknown>;

export async function stripe(
  method: "GET" | "POST" | "DELETE",
  path: string,
  data?: Record<string, unknown>,
  idempotencyKey?: string,
): Promise<StripeObject> {
  const key = process.env["STRIPE_SECRET_KEY"]?.trim();
  if (!key) throw new BillingError("Payments are not set up yet.");
  const body = data ? formEncode(data) : "";
  const url = method === "GET" && body ? `${API}${path}?${body}` : `${API}${path}`;
  const headers: Record<string, string> = {
    authorization: `Bearer ${key}`,
    "stripe-version": "2024-06-20",
  };
  if (method === "POST") headers["content-type"] = "application/x-www-form-urlencoded";
  if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
  const response = await fetch(url, {
    method,
    headers,
    ...(method === "POST" ? { body } : {}),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await response.json().catch(() => ({}))) as StripeObject;
  if (!response.ok) {
    const error = (json["error"] ?? {}) as Record<string, unknown>;
    console.error("Stripe error:", response.status, error["type"], error["message"]);
    throw Object.assign(
      new BillingError("The payment service could not be reached. Please try again."),
      { status: response.status },
    );
  }
  return json;
}

// ---------------------------------------------------------------------------
// Prices. Each plan and interval has one Stripe price, found by its lookup
// key and created the first time it is needed, so nothing is set up by hand
// in the Stripe dashboard. Changing a price in plans.ts creates a new one.

export function lookupKey(plan: PaidPlan, interval: Interval): string {
  const amount = interval === "month" ? PLANS[plan].monthlyUsd : PLANS[plan].yearlyUsd;
  return `seo_intelligence_${plan}_${interval}_usd_${amount}`;
}

export function planFromLookupKey(key: unknown): { plan: PaidPlan; interval: Interval } | null {
  if (typeof key !== "string") return null;
  const match = key.match(/^seo_intelligence_(starter|pro|agency)_(month|year)_usd_\d+$/);
  return match ? { plan: match[1] as PaidPlan, interval: match[2] as Interval } : null;
}

export function addonLookupKey(kind: AddonId, interval: Interval): string {
  const a = ADDONS[kind];
  const amount = interval === "month" ? a.monthlyUsd : a.yearlyUsd;
  // The pack size is in the key from 5 December 2026, so a pack keeps the size it was bought at.
  return `seo_intelligence_addon_${kind}_x${a.unit}_${interval}_usd_${amount}`;
}

export function addonFromLookupKey(
  key: unknown,
): { kind: AddonId; interval: Interval; unit: number } | null {
  if (typeof key !== "string") return null;
  const match = key.match(
    /^seo_intelligence_addon_(sites|keywords)(?:_x(\d+))?_(month|year)_usd_\d+$/,
  );
  if (!match) return null;
  const kind = match[1] as AddonId;
  return {
    kind,
    interval: match[3] as Interval,
    unit: match[2] ? Number(match[2]) : LEGACY_ADDON_UNIT[kind],
  };
}

const priceCache = new Map<string, string>();

/** Finds the Stripe price with this lookup key, creating it the first time. */
async function priceByKey(
  key: string,
  amount: number | null,
  interval: Interval,
  name: string,
  metadata: Record<string, string>,
): Promise<string> {
  const cached = priceCache.get(key);
  if (cached) return cached;
  const found = await stripe("GET", "/prices", { "lookup_keys[]": key, active: "true", limit: 1 });
  const existing = (found["data"] as StripeObject[] | undefined)?.[0];
  let id = typeof existing?.["id"] === "string" ? existing["id"] : null;
  if (!id) {
    if (!amount) throw new BillingError("That plan cannot be bought online.");
    const created = await stripe(
      "POST",
      "/prices",
      {
        currency: "usd",
        unit_amount: Math.round(amount * 100),
        recurring: { interval },
        lookup_key: key,
        product_data: { name },
        metadata,
      },
      `price-${key}`,
    );
    id = String(created["id"]);
  }
  priceCache.set(key, id);
  return id;
}

export async function priceFor(plan: PaidPlan, interval: Interval): Promise<string> {
  const amount = interval === "month" ? PLANS[plan].monthlyUsd : PLANS[plan].yearlyUsd;
  return priceByKey(
    lookupKey(plan, interval),
    amount,
    interval,
    `ForgeXD SEO Intelligence ${PLANS[plan].name}`,
    { plan, interval },
  );
}

export async function addonPriceFor(kind: AddonId, interval: Interval): Promise<string> {
  const a = ADDONS[kind];
  return priceByKey(
    addonLookupKey(kind, interval),
    interval === "month" ? a.monthlyUsd : a.yearlyUsd,
    interval,
    `ForgeXD SEO Intelligence add-on: ${a.unit} ${a.noun}`,
    { addon: kind, interval },
  );
}

// ---------------------------------------------------------------------------
// Subscription items: one plan line, plus one line per add-on kind with a quantity.

const lookupOf = (item: StripeObject) =>
  ((item["price"] ?? {}) as StripeObject)["lookup_key"] as string | undefined;

/** The plan's line on a subscription, wherever Stripe lists it. */
export function planItemOf(items: StripeObject[]): StripeObject | undefined {
  return (
    items.find((i) => planFromLookupKey(lookupOf(i))) ??
    items.find((i) => !addonFromLookupKey(lookupOf(i))) ??
    items[0]
  );
}

/** Packs of each add-on on a subscription. */
export function addonsOf(items: StripeObject[]): Addons {
  const out: Addons = { ...NO_ADDONS };
  for (const item of items) {
    const addon = addonFromLookupKey(lookupOf(item));
    if (addon) out[addon.kind] += Number(item["quantity"] ?? 1);
  }
  return out;
}

/** Extra sites and keywords the packs give, each pack at the size it was bought at. */
export function addonExtraOf(items: StripeObject[]): Addons {
  const out: Addons = { ...NO_ADDONS };
  for (const item of items) {
    const addon = addonFromLookupKey(lookupOf(item));
    if (addon) out[addon.kind] += Number(item["quantity"] ?? 1) * addon.unit;
  }
  return out;
}

export type Target = { plan: PaidPlan; interval: Interval; addons: Addons };

/** What the subscription costs each period once the change is in place, in cents. */
export function amountCents(target: Target): number {
  const pick = (m: number | null, y: number | null) => (target.interval === "month" ? m : y) ?? 0;
  let total = pick(PLANS[target.plan].monthlyUsd, PLANS[target.plan].yearlyUsd);
  for (const kind of Object.keys(ADDONS) as AddonId[])
    total += target.addons[kind] * pick(ADDONS[kind].monthlyUsd, ADDONS[kind].yearlyUsd);
  return Math.round(total * 100);
}

/**
 * The price to use for the plan line: the subscription's own price when the
 * plan and period stay the same, so a subscriber keeps the price they signed up
 * at (prices rose on 5 December 2026), otherwise today's price.
 */
async function planPrice(items: StripeObject[], target: Target): Promise<string> {
  const plan = planItemOf(items);
  const now = planFromLookupKey(plan ? lookupOf(plan) : undefined);
  const id = ((plan?.["price"] ?? {}) as StripeObject)["id"];
  if (now && now.plan === target.plan && now.interval === target.interval && typeof id === "string")
    return id;
  return priceFor(target.plan, target.interval);
}

/**
 * The price for an add-on line: the existing pack's own price when its quantity
 * and period stay the same, so a pack keeps the size it was bought at;
 * otherwise today's pack.
 */
async function addonPrice(
  items: StripeObject[],
  kind: AddonId,
  quantity: number,
  interval: Interval,
): Promise<string> {
  const existing = items.filter((i) => addonFromLookupKey(lookupOf(i))?.kind === kind);
  const only = existing.length === 1 ? existing[0]! : null;
  const info = only ? addonFromLookupKey(lookupOf(only)) : null;
  const id = ((only?.["price"] ?? {}) as StripeObject)["id"];
  if (
    only &&
    info?.interval === interval &&
    Number(only["quantity"] ?? 1) === quantity &&
    typeof id === "string"
  )
    return id;
  return addonPriceFor(kind, interval);
}

/** Item changes that turn the current subscription into the target. */
async function itemUpdates(items: StripeObject[], target: Target): Promise<StripeObject[]> {
  const plan = planItemOf(items);
  if (!plan || typeof plan["id"] !== "string")
    throw new BillingError("That subscription cannot be changed.");
  const updates: StripeObject[] = [{ id: plan["id"], price: await planPrice(items, target) }];
  for (const kind of Object.keys(ADDONS) as AddonId[]) {
    const quantity = target.addons[kind];
    const existing = items.filter((i) => addonFromLookupKey(lookupOf(i))?.kind === kind);
    const [first, ...extra] = existing;
    if (first && quantity > 0)
      updates.push({
        id: first["id"],
        price: await addonPrice(items, kind, quantity, target.interval),
        quantity,
      });
    else if (first) updates.push({ id: first["id"], deleted: "true" });
    else if (quantity > 0)
      updates.push({ price: await addonPriceFor(kind, target.interval), quantity });
    for (const item of extra) updates.push({ id: item["id"], deleted: "true" });
  }
  return updates;
}

/** The target as schedule phase items (price and quantity only). */
async function phaseItems(items: StripeObject[], target: Target): Promise<StripeObject[]> {
  const out: StripeObject[] = [{ price: await planPrice(items, target), quantity: 1 }];
  for (const kind of Object.keys(ADDONS) as AddonId[])
    if (target.addons[kind] > 0)
      out.push({
        price: await addonPrice(items, kind, target.addons[kind], target.interval),
        quantity: target.addons[kind],
      });
  return out;
}

// ---------------------------------------------------------------------------
// Customers, checkout and the portal

type BillingRow = {
  stripe_customer_id: string | null;
  email: string;
  name: string | null;
};

async function customerFor(userId: number): Promise<string> {
  const row = await first<BillingRow>(
    "SELECT stripe_customer_id, email, name FROM users WHERE id = ?",
    [userId],
  );
  if (!row) throw new BillingError("Please sign in again.");
  if (row.stripe_customer_id) return row.stripe_customer_id;
  const customer = await stripe(
    "POST",
    "/customers",
    { email: row.email, name: row.name ?? undefined, metadata: { user_id: userId } },
    `customer-${userId}`,
  );
  const id = String(customer["id"]);
  await exec(
    "UPDATE users SET stripe_customer_id = ?, stripe_customer_livemode = ? WHERE id = ? AND stripe_customer_id IS NULL",
    [id, customer["livemode"] ? 1 : 0, userId],
  );
  return id;
}

export async function createCheckout(
  userId: number,
  plan: PaidPlan,
  interval: Interval,
  appUrl: string,
): Promise<string> {
  const current = await subscriptionFor(userId);
  if (current && ACTIVE.has(current.status)) {
    // Already subscribed: change the existing subscription, so nobody pays twice.
    await changePlan(userId, plan, interval);
    return `${appUrl}/app?billing=changed#billing`;
  }
  const customer = await customerFor(userId);
  const session = await stripe("POST", "/checkout/sessions", {
    mode: "subscription",
    customer,
    client_reference_id: String(userId),
    line_items: [{ price: await priceFor(plan, interval), quantity: 1 }],
    allow_promotion_codes: "true",
    success_url: `${appUrl}/app?billing=success#billing`,
    cancel_url: `${appUrl}/app?billing=cancelled#billing`,
    subscription_data: { metadata: { user_id: userId, plan, interval } },
    metadata: { user_id: userId, plan, interval },
  });
  const url = session["url"];
  if (typeof url !== "string") throw new BillingError("Checkout could not be started.");
  return url;
}

async function stripeSubscriptionFor(
  userId: number,
): Promise<{ sub: StripeObject; items: StripeObject[]; itemId: string; priceId: string }> {
  const row = await first<{ subscription_id: string; status: string }>(
    "SELECT subscription_id, status FROM subscriptions WHERE user_id = ? AND provider = 'stripe'",
    [userId],
  );
  if (!row || !ACTIVE.has(row.status)) {
    throw new BillingError("No active subscription was found to change.");
  }
  const sub = await stripe("GET", `/subscriptions/${row.subscription_id}`, {
    "expand[]": "default_payment_method",
  });
  const items = ((sub["items"] as StripeObject | undefined)?.["data"] ?? []) as StripeObject[];
  const plan = planItemOf(items);
  const itemId = plan?.["id"];
  const priceId = (plan?.["price"] as StripeObject | undefined)?.["id"];
  if (typeof itemId !== "string" || typeof priceId !== "string") {
    throw new BillingError("That subscription cannot be changed.");
  }
  return { sub, items, itemId, priceId };
}

const RANK: Record<PlanId, number> = { free: 0, starter: 1, pro: 2, agency: 3, enterprise: 4 };

/**
 * Downgrades (a lower plan, or yearly to monthly on the same plan) wait for
 * the renewal date: the customer keeps what they paid for, with no credit.
 * Upgrades happen now and charge the difference.
 */
export function changeTiming(
  from: { plan: PlanId; interval: Interval },
  to: { plan: PaidPlan; interval: Interval },
): "now" | "renewal" {
  if (RANK[to.plan] < RANK[from.plan]) return "renewal";
  if (to.plan === from.plan && from.interval === "year" && to.interval === "month") {
    return "renewal";
  }
  return "now";
}

/** Fewer packs also wait for the renewal date, like a downgrade. */
export function targetTiming(
  from: { plan: PlanId; interval: Interval; addons: Addons },
  to: Target,
): "now" | "renewal" {
  if (changeTiming(from, to) === "renewal") return "renewal";
  if ((Object.keys(ADDONS) as AddonId[]).some((k) => to.addons[k] < from.addons[k]))
    return "renewal";
  return "now";
}

export type PlanChangePreview = {
  /** "now" changes and charges straight away; "renewal" waits for the renewal date. */
  when: "now" | "renewal";
  /** Cents charged now; negative means a credit to the next invoice. */
  dueNowCents: number;
  card: string | null;
  nextAmountCents: number;
  nextDate: string | null;
  prorationDate: number;
};

/** A line on a preview invoice that comes from the plan change itself. */
function isProration(line: StripeObject): boolean {
  if (line["proration"] === true) return true;
  const parent = line["parent"] as StripeObject | undefined;
  const details = (parent?.["subscription_item_details"] ?? parent?.["invoice_item_details"]) as
    StripeObject | undefined;
  return details?.["proration"] === true;
}

async function cardFor(sub: StripeObject): Promise<string | null> {
  let method = sub["default_payment_method"] as StripeObject | string | null | undefined;
  if (!method) {
    const customer = await stripe("GET", `/customers/${String(sub["customer"])}`, {
      "expand[]": "invoice_settings.default_payment_method",
    });
    method = (customer["invoice_settings"] as StripeObject | undefined)?.[
      "default_payment_method"
    ] as StripeObject | string | null | undefined;
  }
  if (typeof method === "string") method = await stripe("GET", `/payment_methods/${method}`);
  const card = (method as StripeObject | null | undefined)?.["card"] as StripeObject | undefined;
  if (!card) return null;
  const brand = String(card["brand"] ?? "card");
  const name =
    brand === "amex" ? "American Express" : brand.charAt(0).toUpperCase() + brand.slice(1);
  return `${name} ending ${String(card["last4"] ?? "")}`;
}

function periodEndOf(sub: StripeObject): number | null {
  const items = ((sub["items"] as StripeObject | undefined)?.["data"] ?? []) as StripeObject[];
  const end = Number(sub["current_period_end"] ?? items[0]?.["current_period_end"]);
  return Number.isFinite(end) && end > 0 ? end : null;
}

async function currentPlanOf(userId: number): Promise<{ plan: PlanId; interval: Interval }> {
  const info = await subscriptionFor(userId);
  if (!info) throw new BillingError("No active subscription was found to change.");
  return { plan: info.plan, interval: info.interval };
}

/** The subscription now: plan, interval and packs, read from Stripe. */
async function currentTarget(userId: number) {
  const { plan, interval } = await currentPlanOf(userId);
  const found = await stripeSubscriptionFor(userId);
  return { from: { plan, interval, addons: addonsOf(found.items) }, ...found };
}

/** A plan change keeps the packs where the new plan allows them. */
function planTarget(from: { addons: Addons }, plan: PaidPlan, interval: Interval): Target {
  return { plan, interval, addons: addonsAllowed(plan) ? { ...from.addons } : { ...NO_ADDONS } };
}

/** Shows exactly what a change would charge or credit, before anything happens. */
export async function previewTargetChange(
  userId: number,
  target: Target | ((from: { addons: Addons }) => Target),
): Promise<PlanChangePreview> {
  const { from, sub, items } = await currentTarget(userId);
  const to = typeof target === "function" ? target(from) : target;
  const when = targetTiming(from, to);
  const prorationDate = Math.floor(Date.now() / 1000);
  const end = periodEndOf(sub);
  const base = {
    when,
    nextAmountCents: amountCents(to),
    nextDate: end ? new Date(end * 1000).toISOString() : null,
    prorationDate,
  };
  if (when === "renewal") {
    return { ...base, dueNowCents: 0, card: await cardFor(sub) };
  }
  const updates = await itemUpdates(items, to);
  let invoice: StripeObject;
  try {
    invoice = await stripe("POST", "/invoices/create_preview", {
      customer: String(sub["customer"]),
      subscription: String(sub["id"]),
      subscription_details: {
        items: updates,
        proration_behavior: "always_invoice",
        proration_date: prorationDate,
      },
    });
  } catch {
    // Older API versions only have the upcoming invoice endpoint.
    invoice = await stripe("GET", "/invoices/upcoming", {
      customer: String(sub["customer"]),
      subscription: String(sub["id"]),
      subscription_items: updates,
      subscription_proration_behavior: "always_invoice",
      subscription_proration_date: prorationDate,
    });
  }
  const lines = ((invoice["lines"] as StripeObject | undefined)?.["data"] ?? []) as StripeObject[];
  const dueNowCents = lines
    .filter(isProration)
    .reduce((sum, line) => sum + Number(line["amount"] ?? 0), 0);
  return { ...base, dueNowCents, card: await cardFor(sub) };
}

export async function previewPlanChange(
  userId: number,
  plan: PaidPlan,
  interval: Interval,
): Promise<PlanChangePreview> {
  return previewTargetChange(userId, (from) => planTarget(from, plan, interval));
}

async function releaseSchedule(sub: StripeObject): Promise<void> {
  const schedule = sub["schedule"];
  const id = typeof schedule === "string" ? schedule : (schedule as StripeObject | null)?.["id"];
  if (typeof id === "string") await stripe("POST", `/subscription_schedules/${id}/release`);
}

/**
 * Changes an existing subscription. Upgrades and new packs happen now, using
 * the same proration time as the preview so the charge matches what was shown;
 * if the card fails, nothing changes. Downgrades and fewer packs are scheduled
 * for the renewal date with a Stripe subscription schedule, so the customer
 * keeps what they paid for until then.
 */
export async function changeToTarget(
  userId: number,
  target: Target | ((from: { addons: Addons }) => Target),
  prorationDate?: number,
): Promise<void> {
  const { from, sub, items } = await currentTarget(userId);
  const to = typeof target === "function" ? target(from) : target;
  const when = targetTiming(from, to);

  if (when === "renewal") {
    let scheduleId =
      typeof sub["schedule"] === "string"
        ? sub["schedule"]
        : ((sub["schedule"] as StripeObject | null)?.["id"] as string | undefined);
    if (!scheduleId) {
      const created = await stripe("POST", "/subscription_schedules", {
        from_subscription: String(sub["id"]),
      });
      scheduleId = String(created["id"]);
    }
    const schedule = await stripe("GET", `/subscription_schedules/${scheduleId}`);
    const phase = (schedule["current_phase"] ?? {}) as StripeObject;
    const start = Number(phase["start_date"]);
    const end = Number(phase["end_date"] ?? periodEndOf(sub));
    const current = items.map((i) => ({
      price: String(((i["price"] ?? {}) as StripeObject)["id"]),
      quantity: Number(i["quantity"] ?? 1),
    }));
    await stripe("POST", `/subscription_schedules/${scheduleId}`, {
      end_behavior: "release",
      proration_behavior: "none",
      phases: [
        { items: current, start_date: start, end_date: end },
        { items: await phaseItems(items, to), iterations: 1 },
      ],
      metadata: { user_id: userId, plan: to.plan, interval: to.interval },
    });
    await exec(
      `UPDATE subscriptions SET scheduled_plan = ?, scheduled_interval = ?, scheduled_at = ?,
          scheduled_addon_sites = ?, scheduled_addon_keywords = ?
        WHERE user_id = ?`,
      [
        to.plan,
        to.interval,
        Number.isFinite(end) ? new Date(end * 1000) : null,
        to.addons.sites,
        to.addons.keywords,
        userId,
      ],
    );
    return;
  }

  const samePlan = to.plan === from.plan && to.interval === from.interval;
  if (samePlan && sub["schedule"]) {
    // Adding packs would silently cancel a change that is waiting.
    throw new BillingError(
      "You have a change waiting for your renewal date. Keep your current plan first, then add packs.",
    );
  }
  // An upgrade replaces any downgrade that was waiting.
  await releaseSchedule(sub);
  const now = Math.floor(Date.now() / 1000);
  // Stripe only accepts a recent proration time; a preview is honoured for 30 minutes.
  const at =
    prorationDate && prorationDate <= now && now - prorationDate < 30 * 60 ? prorationDate : now;
  const updated = await stripe("POST", `/subscriptions/${String(sub["id"])}`, {
    items: await itemUpdates(items, to),
    proration_behavior: "always_invoice",
    proration_date: at,
    payment_behavior: "error_if_incomplete",
    cancel_at_period_end: "false",
    metadata: { user_id: userId, plan: to.plan, interval: to.interval },
  });
  await applySubscription(updated);
}

export async function changePlan(
  userId: number,
  plan: PaidPlan,
  interval: Interval,
  prorationDate?: number,
): Promise<void> {
  await changeToTarget(userId, (from) => planTarget(from, plan, interval), prorationDate);
}

/** Cancels a downgrade that is waiting for the renewal date. */
export async function cancelScheduledChange(userId: number): Promise<void> {
  const { sub } = await stripeSubscriptionFor(userId);
  await releaseSchedule(sub);
  await exec(
    `UPDATE subscriptions SET scheduled_plan = NULL, scheduled_interval = NULL, scheduled_at = NULL,
        scheduled_addon_sites = NULL, scheduled_addon_keywords = NULL WHERE user_id = ?`,
    [userId],
  );
}

export async function createPortal(userId: number, appUrl: string): Promise<string> {
  const customer = await customerFor(userId);
  const session = await stripe("POST", "/billing_portal/sessions", {
    customer,
    return_url: `${appUrl}/app#billing`,
  });
  const url = session["url"];
  if (typeof url !== "string") throw new BillingError("The billing page could not be opened.");
  return url;
}

// ---------------------------------------------------------------------------
// Subscriptions and plans

/** Statuses where the paid plan applies. past_due keeps access while Stripe retries the card. */
const ACTIVE = new Set(["active", "trialing", "past_due"]);

export type SubscriptionInfo = {
  plan: PlanId;
  interval: Interval;
  status: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  /** Add-on packs on the subscription. */
  addons: Addons;
  /** A downgrade, or fewer packs, waiting for the renewal date. */
  scheduled: { plan: PlanId; interval: Interval; at: string | null; addons: Addons } | null;
};

export async function subscriptionFor(userId: number): Promise<SubscriptionInfo | null> {
  const row = await first<{
    plan: string;
    billing_interval: string;
    status: string;
    current_period_end: Date | string | null;
    cancel_at_period_end: number;
    scheduled_plan: string | null;
    scheduled_interval: string | null;
    scheduled_at: Date | string | null;
    addon_sites: number;
    addon_keywords: number;
    scheduled_addon_sites: number | null;
    scheduled_addon_keywords: number | null;
  }>(
    `SELECT plan, billing_interval, status, current_period_end, cancel_at_period_end,
            scheduled_plan, scheduled_interval, scheduled_at, addon_sites, addon_keywords,
            scheduled_addon_sites, scheduled_addon_keywords
       FROM subscriptions WHERE user_id = ?`,
    [userId],
  );
  if (!row) return null;
  return {
    plan: isPlanId(row.plan) ? row.plan : "free",
    interval: row.billing_interval === "year" ? "year" : "month",
    status: row.status,
    currentPeriodEnd: row.current_period_end
      ? new Date(row.current_period_end).toISOString()
      : null,
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    addons: { sites: Number(row.addon_sites ?? 0), keywords: Number(row.addon_keywords ?? 0) },
    scheduled:
      row.scheduled_plan && isPlanId(row.scheduled_plan)
        ? {
            plan: row.scheduled_plan,
            interval: row.scheduled_interval === "year" ? "year" : "month",
            at: row.scheduled_at ? new Date(row.scheduled_at).toISOString() : null,
            addons: {
              sites: Number(row.scheduled_addon_sites ?? 0),
              keywords: Number(row.scheduled_addon_keywords ?? 0),
            },
          }
        : null,
  };
}

/** Saves a Stripe subscription and sets the user's plan from it. */
export async function applySubscription(sub: StripeObject): Promise<void> {
  const metadata = (sub["metadata"] ?? {}) as Record<string, string>;
  const customer = String(sub["customer"] ?? "");
  let userId = Number(metadata["user_id"]);
  if (!Number.isInteger(userId) || userId <= 0) {
    const row = await first<{ id: number }>("SELECT id FROM users WHERE stripe_customer_id = ?", [
      customer,
    ]);
    userId = Number(row?.id);
  }
  if (!Number.isInteger(userId) || userId <= 0) {
    console.error("Stripe subscription for an unknown customer:", customer);
    return;
  }
  const items = ((sub["items"] as StripeObject | undefined)?.["data"] ?? []) as StripeObject[];
  const planItem = planItemOf(items);
  const price = (planItem?.["price"] ?? {}) as StripeObject;
  const fromPrice = planFromLookupKey(price["lookup_key"]);
  const interval: Interval =
    fromPrice?.interval ??
    ((price["recurring"] as StripeObject | undefined)?.["interval"] === "year" ? "year" : "month");
  const plan: PlanId =
    fromPrice?.plan ?? (isPaidPlan(metadata["plan"]) ? metadata["plan"] : "free");
  const status = String(sub["status"] ?? "incomplete");
  const periodEnd = Number(sub["current_period_end"] ?? planItem?.["current_period_end"]);
  const addons = addonsAllowed(plan) ? addonsOf(items) : { ...NO_ADDONS };
  const extra = addonsAllowed(plan) ? addonExtraOf(items) : { ...NO_ADDONS };
  const end = Number.isFinite(periodEnd) && periodEnd > 0 ? new Date(periodEnd * 1000) : null;

  await exec(
    `INSERT INTO subscriptions
       (user_id, provider, subscription_id, customer_id, plan, billing_interval, status, current_period_end, cancel_at_period_end, livemode, addon_sites, addon_keywords, addon_sites_extra, addon_keywords_extra)
     VALUES (?, 'stripe', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE provider = VALUES(provider), subscription_id = VALUES(subscription_id),
       customer_id = VALUES(customer_id), plan = VALUES(plan), billing_interval = VALUES(billing_interval),
       status = VALUES(status), current_period_end = VALUES(current_period_end),
       cancel_at_period_end = VALUES(cancel_at_period_end), livemode = VALUES(livemode),
       addon_sites = VALUES(addon_sites), addon_keywords = VALUES(addon_keywords),
       addon_sites_extra = VALUES(addon_sites_extra), addon_keywords_extra = VALUES(addon_keywords_extra)`,
    [
      userId,
      String(sub["id"]),
      customer,
      plan,
      interval,
      status,
      end,
      sub["cancel_at_period_end"] ? 1 : 0,
      sub["livemode"] ? 1 : 0,
      addons.sites,
      addons.keywords,
      extra.sites,
      extra.keywords,
    ],
  ); // A scheduled downgrade is finished once Stripe has no schedule left, or the
  // subscription is already on the scheduled plan.
  await exec(
    `UPDATE subscriptions SET scheduled_plan = NULL, scheduled_interval = NULL, scheduled_at = NULL,
        scheduled_addon_sites = NULL, scheduled_addon_keywords = NULL
      WHERE user_id = ? AND (? OR (scheduled_plan = ? AND scheduled_interval = ?
        AND COALESCE(scheduled_addon_sites, 0) = ? AND COALESCE(scheduled_addon_keywords, 0) = ?))`,
    [userId, sub["schedule"] ? 0 : 1, plan, interval, addons.sites, addons.keywords],
  );
  // Top-up credits are paid for on their own and never expire: they stay
  // when a subscription ends, ready if the customer comes back.
  const before = await first<{ plan: string }>("SELECT plan FROM users WHERE id = ?", [userId]);
  const after = ACTIVE.has(status) ? plan : "free";
  await exec("UPDATE users SET plan = ? WHERE id = ?", [after, userId]);
  if (before && before.plan !== after)
    await (
      await import("./activity.server")
    ).logAction(userId, "plan_changed", `${before.plan} to ${after}`);
}

// ---------------------------------------------------------------------------
// Webhook

/** Checks the Stripe-Signature header. Rejects anything older than 5 minutes. */
export function verifySignature(
  payload: string,
  header: string | null,
  secret: string,
  now = Date.now(),
): boolean {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.split("=") as [string, string]);
  const timestamp = Number(parts.find(([k]) => k === "t")?.[1]);
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!Number.isFinite(timestamp) || !signatures.length) return false;
  if (Math.abs(now / 1000 - timestamp) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest();
  return signatures.some((sig) => {
    const given = Buffer.from(sig, "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

const HANDLED = new Set([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  // AI credit top-ups: added when their invoice is paid, taken back on a
  // refund or a dispute.
  "invoice.paid",
  "charge.refunded",
  "charge.dispute.created",
  "charge.dispute.updated",
  "charge.dispute.closed",
]);

export async function handleWebhook(payload: string, signature: string | null): Promise<number> {
  const secret = process.env["STRIPE_WEBHOOK_SECRET"]?.trim() ?? "";
  if (!verifySignature(payload, signature, secret)) return 400;
  const event = JSON.parse(payload) as StripeObject;
  const type = String(event["type"] ?? "");
  if (!HANDLED.has(type)) return 200;

  // Each event is handled once, even when Stripe sends it again.
  const seen = await exec("INSERT IGNORE INTO billing_events (id, type) VALUES (?, ?)", [
    String(event["id"]),
    type,
  ]);
  if (seen.affectedRows === 0) return 200;

  try {
    const object = ((event["data"] as StripeObject | undefined)?.["object"] ?? {}) as StripeObject;
    if (type === "invoice.paid") {
      const { settleInvoice } = await import("./ai-credits.server");
      await settleInvoice(object);
    } else if (type === "charge.refunded") {
      const { topupRefunded } = await import("./ai-credits.server");
      await topupRefunded(object);
    } else if (type.startsWith("charge.dispute.")) {
      const { topupDisputed } = await import("./ai-credits.server");
      await topupDisputed(object);
    } else if (type === "checkout.session.completed") {
      const subscriptionId = object["subscription"];
      if (typeof subscriptionId === "string") {
        // Read the subscription fresh, so the newest state always wins.
        await applySubscription(await stripe("GET", `/subscriptions/${subscriptionId}`));
      }
    } else {
      const fresh =
        type === "customer.subscription.deleted"
          ? object
          : await stripe("GET", `/subscriptions/${String(object["id"])}`);
      await applySubscription(fresh);
    }
    return 200;
  } catch (error) {
    // Let Stripe retry later.
    await exec("DELETE FROM billing_events WHERE id = ?", [String(event["id"])]);
    const { alert } = await import("./mail.server");
    await alert("stripe_webhook", "A Stripe webhook failed (Stripe will retry)", error);
    return 500;
  }
}

export type InvoiceInfo = {
  id: string;
  number: string | null;
  date: string;
  amountCents: number;
  currency: string;
  status: string;
  description: string;
  pdfUrl: string | null;
  viewUrl: string | null;
};

/** The customer's invoices from Stripe, newest first. Links point to Stripe's own pages. */
export async function listInvoices(userId: number, limit = 24): Promise<InvoiceInfo[]> {
  const row = await first<{ stripe_customer_id: string | null }>(
    "SELECT stripe_customer_id FROM users WHERE id = ?",
    [userId],
  );
  if (!row?.stripe_customer_id || !stripeConfigured()) return [];
  const result = await stripe("GET", "/invoices", {
    customer: row.stripe_customer_id,
    limit: Math.min(100, Math.max(1, limit)),
  });
  const list = (result["data"] ?? []) as StripeObject[];
  return list
    .filter((inv) => inv["status"] !== "draft")
    .map((inv) => {
      const lines = ((inv["lines"] as StripeObject | undefined)?.["data"] ?? []) as StripeObject[];
      const planChange = lines.some((l) => isProration(l));
      const names = lines
        .filter((l) => !isProration(l) && typeof l["description"] === "string")
        .map((l) => String(l["description"]));
      return {
        id: String(inv["id"]),
        number: typeof inv["number"] === "string" ? inv["number"] : null,
        date: new Date(Number(inv["created"] ?? 0) * 1000).toISOString(),
        amountCents: Number(inv["total"] ?? 0),
        currency: String(inv["currency"] ?? "usd").toUpperCase(),
        status: String(inv["status"] ?? ""),
        description: planChange
          ? "Plan change"
          : (names[0]?.replace(/^\d+\s×\s/, "").replace(/\s*\(at [^)]*\)$/, "") ?? "Subscription"),
        pdfUrl: typeof inv["invoice_pdf"] === "string" ? inv["invoice_pdf"] : null,
        viewUrl: typeof inv["hosted_invoice_url"] === "string" ? inv["hosted_invoice_url"] : null,
      };
    });
}

/**
 * After switching to live keys, test mode billing must not linger: test
 * subscriptions are removed, the plans they gave drop to Free, and test
 * customer ids are cleared so a live customer is created on the next
 * checkout. Only ever runs on live keys, and never touches live rows.
 */
export async function clearTestBilling(): Promise<void> {
  if (stripeMode() !== "live") return;
  await exec(
    `UPDATE users u JOIN subscriptions s ON s.user_id = u.id
        SET u.plan = 'free'
      WHERE COALESCE(s.livemode, 0) = 0 AND u.plan IN ('starter', 'pro', 'agency')`,
  );
  await exec("DELETE FROM subscriptions WHERE COALESCE(livemode, 0) = 0");
  await exec(
    "UPDATE users SET stripe_customer_id = NULL, stripe_customer_livemode = NULL WHERE stripe_customer_id IS NOT NULL AND COALESCE(stripe_customer_livemode, 0) = 0",
  );
}
