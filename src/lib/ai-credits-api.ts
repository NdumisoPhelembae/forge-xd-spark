// Server functions for AI credits: the balance, usage history and top-ups.
import { createServerFn } from "@tanstack/react-start";
import type { Balance } from "./server/ai-credits.server";

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

export type CreditsState = {
  balance: Balance;
  history: Array<{
    when: string;
    kind: string;
    feature: string;
    credits: number;
    paid: boolean | null;
  }>;
  canBuy: boolean;
};

export const getCredits = createServerFn({ method: "GET" }).handler(
  async (): Promise<CreditsState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const credits = await import("./server/ai-credits.server");
    const billing = await import("./server/billing.server");
    try {
      return {
        balance: await credits.balanceFor(user),
        history: await credits.ledgerFor(user, 30),
        canBuy: billing.canPurchase(user.email),
      };
    } catch (error) {
      console.error("AI credits state failed:", error);
      return null;
    }
  },
);

export const buyCredits = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ ok: true; added: number } | { ok: false; error: string }> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    // Top-ups charge the owner's card, so only the owner can buy them.
    if (user.role !== "owner") return { ok: false, error: "Only the account owner can do that." };
    const credits = await import("./server/ai-credits.server");
    const billing = await import("./server/billing.server");
    if (!billing.canPurchase(user.email)) return { ok: false, error: "Top-ups open soon." };
    try {
      return { ok: true, added: await credits.buyTopup(user) };
    } catch (error) {
      if (error instanceof credits.CreditError) return { ok: false, error: error.message };
      console.error("AI credit top-up failed:", error);
      return {
        ok: false,
        error: "The top-up did not go through, and you were not charged. Please try again.",
      };
    }
  },
);
