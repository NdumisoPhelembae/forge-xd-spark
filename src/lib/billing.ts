// Server function for the Plan and billing tab in /app.
import { createServerFn } from "@tanstack/react-start";
import type { SubscriptionInfo } from "./server/billing.server";

export type BillingState = {
  available: boolean;
  testMode: boolean;
  subscription: SubscriptionInfo | null;
};

export const getBillingState = createServerFn({ method: "GET" }).handler(
  async (): Promise<BillingState | null> => {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
    const user = await userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
    if (!user) return null;
    const { stripeConfigured, stripeMode, subscriptionFor } =
      await import("./server/billing.server");
    return {
      available: stripeConfigured(),
      testMode: stripeMode() === "test",
      subscription: await subscriptionFor(user.id),
    };
  },
);
