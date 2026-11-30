// Server function for the Plan and billing tab in /app.
import { createServerFn } from "@tanstack/react-start";
import type { InvoiceInfo, PlanChangePreview, SubscriptionInfo } from "./server/billing.server";

export type BillingState = {
  /** Billing is set up and this account may buy (test mode allows only the owner). */
  available: boolean;
  testMode: boolean;
  subscription: SubscriptionInfo | null;
};

export const getBillingState = createServerFn({ method: "GET" }).handler(
  async (): Promise<BillingState | null> => {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
    const user = await userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
    // Billing belongs to the owner; team members and clients do not see it.
    if (!user || user.role !== "owner") return null;
    const { canPurchase, stripeMode, subscriptionFor } = await import("./server/billing.server");
    const available = canPurchase(user.email);
    return {
      available,
      testMode: available && stripeMode() === "test",
      subscription: await subscriptionFor(user.id),
    };
  },
);

type ChangeInput = { plan: string; interval: "month" | "year"; prorationDate?: number };

function readChange(data: unknown): ChangeInput {
  const d = (data ?? {}) as Record<string, unknown>;
  return {
    plan: String(d["plan"] ?? ""),
    interval: d["interval"] === "year" ? "year" : "month",
    ...(typeof d["prorationDate"] === "number" ? { prorationDate: d["prorationDate"] } : {}),
  };
}

async function billingUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

export type PreviewResult = { ok: true; preview: PlanChangePreview } | { ok: false; error: string };

export const previewChange = createServerFn({ method: "POST" })
  .inputValidator(readChange)
  .handler(async ({ data }): Promise<PreviewResult> => {
    const user = await billingUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    if (user.role !== "owner") return { ok: false, error: "Only the account owner can do that." };
    const billing = await import("./server/billing.server");
    if (!billing.isPaidPlan(data.plan)) return { ok: false, error: "Choose a plan." };
    if (!billing.canPurchase(user.email)) return { ok: false, error: "Upgrades open soon." };
    try {
      return {
        ok: true,
        preview: await billing.previewPlanChange(user.id, data.plan, data.interval),
      };
    } catch (error) {
      if (!(error instanceof billing.BillingError)) console.error("Plan preview failed:", error);
      return {
        ok: false,
        error:
          error instanceof billing.BillingError
            ? error.message
            : "The price could not be worked out. Please try again.",
      };
    }
  });

export const confirmChange = createServerFn({ method: "POST" })
  .inputValidator(readChange)
  .handler(async ({ data }): Promise<{ ok: true } | { ok: false; error: string }> => {
    const user = await billingUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    if (user.role !== "owner") return { ok: false, error: "Only the account owner can do that." };
    const billing = await import("./server/billing.server");
    if (!billing.isPaidPlan(data.plan)) return { ok: false, error: "Choose a plan." };
    if (!billing.canPurchase(user.email)) return { ok: false, error: "Upgrades open soon." };
    try {
      await billing.changePlan(user.id, data.plan, data.interval, data.prorationDate);
      return { ok: true };
    } catch (error) {
      console.error("Plan change failed:", error);
      return {
        ok: false,
        error:
          "The change did not go through, so your plan has not changed. If your card was declined, update it in Manage billing and try again.",
      };
    }
  });

export const cancelScheduled = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ ok: boolean; error?: string }> => {
    const user = await billingUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    if (user.role !== "owner") return { ok: false, error: "Only the account owner can do that." };
    const billing = await import("./server/billing.server");
    try {
      await billing.cancelScheduledChange(user.id);
      return { ok: true };
    } catch (error) {
      if (error instanceof Error && error.name === "ReadOnlyError")
        return { ok: false, error: error.message };
      console.error("Cancelling a scheduled change failed:", error);
      return { ok: false, error: "That could not be cancelled. Please try again." };
    }
  },
);

export const getInvoices = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ ok: true; invoices: InvoiceInfo[] } | { ok: false }> => {
    const user = await billingUser();
    if (!user || user.role !== "owner") return { ok: false };
    const { listInvoices } = await import("./server/billing.server");
    try {
      return { ok: true, invoices: await listInvoices(user.id) };
    } catch (error) {
      console.error("Listing invoices failed:", error);
      return { ok: false };
    }
  },
);
