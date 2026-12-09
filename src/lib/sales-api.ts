// Server functions for the Sales by channel tab.
import { createServerFn } from "@tanstack/react-start";
import type { SalesState } from "./server/sales.server";

async function currentUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

export const getSales = createServerFn({ method: "GET" }).handler(
  async (): Promise<SalesState | null> => {
    const user = await currentUser();
    if (!user) return null;
    const { salesState } = await import("./server/sales.server");
    try {
      return await salesState(user);
    } catch (error) {
      console.error("Sales by channel failed:", error);
      return null;
    }
  },
);

const amount = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};

export const saveSalesValues = createServerFn({ method: "POST" })
  .inputValidator((input: { seoSpend: unknown; leadValue: unknown }) => ({
    seoSpend: amount(input.seoSpend),
    leadValue: amount(input.leadValue),
  }))
  .handler(async ({ data }): Promise<{ ok: true } | { ok: false; error: string }> => {
    const user = await currentUser();
    if (!user) return { ok: false, error: "Sign in again." };
    const mod = await import("./server/sales.server");
    try {
      await mod.saveValues(user, data);
      return { ok: true };
    } catch (error) {
      if (error instanceof mod.SalesError) return { ok: false, error: error.message };
      console.error("Saving sales values failed:", error);
      return { ok: false, error: "These could not be saved. Try again." };
    }
  });
