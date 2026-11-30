// Server functions for the cannibalisation finder in /app.
import { createServerFn } from "@tanstack/react-start";
import type { CannibalResult } from "./server/cannibal.server";

export type CannibalState = {
  available: boolean;
  connected: boolean;
  latest: CannibalResult | null;
  canRefresh: boolean;
};

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

// The check reruns with the weekly Search Console update; by hand only when it is older.
const WEEK = 7 * 24 * 60 * 60 * 1000;

export const getCannibalState = createServerFn({ method: "GET" }).handler(
  async (): Promise<CannibalState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { planFor } = await import("./plans");
    const available = planFor(user.plan).limits.cannibalisation;
    const gsc = await import("./server/search-console.server");
    const connected = Boolean((await gsc.isConnected(user.id)) && (await gsc.liveSite(user.id)));
    if (!available) return { available, connected, latest: null, canRefresh: false };
    const { latestCannibalisation } = await import("./server/cannibal.server");
    const latest = await latestCannibalisation(user.id);
    return {
      available,
      connected,
      latest,
      canRefresh: !latest || Date.now() - new Date(latest.createdAt).getTime() > WEEK,
    };
  },
);

export const runCannibal = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ ok: true } | { ok: false; error: string }> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const mod = await import("./server/cannibal.server");
    const gsc = await import("./server/search-console.server");
    const latest = await mod.latestCannibalisation(user.id);
    if (latest && Date.now() - new Date(latest.createdAt).getTime() < WEEK) {
      return {
        ok: false,
        error:
          "This was checked in the last week. It runs again automatically with your weekly Search Console update.",
      };
    }
    try {
      await mod.runCannibalisation(user.id, user.plan);
      return { ok: true };
    } catch (error) {
      if (error instanceof mod.CannibalError || error instanceof gsc.GscError) {
        return { ok: false, error: error.message };
      }
      if (error instanceof Error && error.name === "ReadOnlyError")
        return { ok: false, error: error.message };
      console.error("Cannibalisation check failed:", error);
      return { ok: false, error: "Search Console could not be reached. Please try again later." };
    }
  },
);
