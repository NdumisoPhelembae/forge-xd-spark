// Server functions for the live Search Console connection in /app.
import { createServerFn } from "@tanstack/react-start";
import type { Property } from "./server/search-console.server";

export type GscState = {
  available: boolean;
  connected: boolean;
  property: string | null;
  lastRefresh: string | null;
  nextRefresh: string | null;
  canRefreshNow: boolean;
  /** Free: live updates left this month; null on plans with weekly updates. */
  pullsLeft: number | null;
};

export type GscResult = { ok: true } | { ok: false; error: string; reconnect?: boolean };

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

async function guard(task: () => Promise<void>): Promise<GscResult> {
  const { GscError } = await import("./server/search-console.server");
  try {
    await task();
    return { ok: true };
  } catch (error) {
    if (error instanceof GscError) {
      return { ok: false, error: error.message, reconnect: error.code === "reconnect" };
    }
    if (error instanceof Error && error.name === "ReadOnlyError")
      return { ok: false, error: error.message };
    console.error("Search Console action failed:", error);
    return { ok: false, error: "Something went wrong with Search Console. Please try again." };
  }
}

export const getGscState = createServerFn({ method: "GET" }).handler(
  async (): Promise<GscState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { planFor } = await import("./plans");
    const gsc = await import("./server/search-console.server");
    const available = planFor(user.plan).limits.liveSearchConsole;
    const connected = await gsc.isConnected(user.id);
    const site = connected ? await gsc.liveSite(user.id) : null;
    const last = site ? await gsc.lastLiveRefresh(user.id) : null;
    const day = 24 * 60 * 60 * 1000;
    const pullsLeft = await gsc.livePullsLeft(user.id, user.plan);
    const now = new Date();
    const firstOfNext = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    return {
      available,
      connected,
      property: site?.gsc_property ?? null,
      lastRefresh: last?.toISOString() ?? null,
      nextRefresh:
        pullsLeft !== null
          ? pullsLeft > 0
            ? null
            : firstOfNext.toISOString()
          : last
            ? new Date(last.getTime() + gsc.REFRESH_DAYS * day).toISOString()
            : null,
      // Weekly plans update automatically; a manual pull is only for a site with no data yet.
      canRefreshNow: pullsLeft !== null ? pullsLeft > 0 : !last,
      pullsLeft,
    };
  },
);

export const listGscProperties = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ ok: true; properties: Property[] } | { ok: false; error: string }> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    if (user.role !== "owner") return { ok: false, error: "Only the account owner can do that." };
    const gsc = await import("./server/search-console.server");
    try {
      return { ok: true, properties: await gsc.listProperties(user.id) };
    } catch (error) {
      if (error instanceof gsc.GscError) return { ok: false, error: error.message };
      if (error instanceof Error && error.name === "ReadOnlyError")
        return { ok: false, error: error.message };
      console.error("Listing Search Console properties failed:", error);
      return { ok: false, error: "Your Search Console properties could not be loaded." };
    }
  },
);

export const chooseGscProperty = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => ({
    property: String((data as { property?: unknown } | null)?.property ?? "").slice(0, 300),
  }))
  .handler(async ({ data }): Promise<GscResult> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    if (user.role !== "owner") return { ok: false, error: "Only the account owner can do that." };
    const gsc = await import("./server/search-console.server");
    return guard(() => gsc.chooseProperty(user.id, user.plan, data.property));
  });

export const refreshGscNow = createServerFn({ method: "POST" }).handler(
  async (): Promise<GscResult> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const gsc = await import("./server/search-console.server");
    const last = await gsc.lastLiveRefresh(user.id);
    const { planFor } = await import("./plans");
    if (last && planFor(user.plan).limits.livePullsPerMonth === null) {
      const next = new Date(last.getTime() + gsc.REFRESH_DAYS * 24 * 60 * 60 * 1000);
      return {
        ok: false,
        error: `Your data updates automatically every week. The next update is due ${next.toLocaleDateString("en-GB", { day: "numeric", month: "long" })}.`,
      };
    }
    return guard(async () => {
      const giveBack = await gsc.takeLivePull(user.id, user.plan);
      try {
        await gsc.refreshLiveReport(user.id, user.plan);
      } catch (error) {
        await giveBack();
        throw error;
      }
    });
  },
);

export const disconnectGsc = createServerFn({ method: "POST" }).handler(
  async (): Promise<GscResult> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    if (user.role !== "owner") return { ok: false, error: "Only the account owner can do that." };
    const gsc = await import("./server/search-console.server");
    return guard(() => gsc.disconnect(user.id));
  },
);
