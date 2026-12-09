// Server functions for the dashboard's site summary row and the
// Opportunities tab (quick ranking wins, pages losing clicks, rising searches).
import { createServerFn } from "@tanstack/react-start";
import type { SiteSummary } from "./server/site-summary.server";
import type { StoredTrends } from "./server/gsc-trends.server";

export type OpportunitiesState = {
  available: boolean;
  connected: boolean;
  siteUrl: string | null;
  stored: StoredTrends | null;
  /** Update now is allowed once a day. */
  canRefresh: boolean;
};

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

export const getSiteSummary = createServerFn({ method: "GET" }).handler(
  async (): Promise<SiteSummary | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { siteSummary } = await import("./server/site-summary.server");
    return siteSummary(user).catch((error) => {
      console.error("Site summary failed:", error);
      return null;
    });
  },
);

export const getOpportunities = createServerFn({ method: "GET" }).handler(
  async (): Promise<OpportunitiesState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { opportunitiesFor } = await import("./server/site-summary.server");
    return opportunitiesFor(user);
  },
);

export const refreshOpportunities = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ ok: true } | { ok: false; error: string }> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { opportunitiesFor } = await import("./server/site-summary.server");
    const state = await opportunitiesFor(user);
    if (!state.canRefresh)
      return {
        ok: false,
        error: "Updated in the last 24 hours. Search Console data changes daily.",
      };
    try {
      const { refreshTrends } = await import("./server/gsc-trends.server");
      await refreshTrends(user.id, user.plan);
      return { ok: true };
    } catch (error) {
      const { GscError } = await import("./server/search-console.server");
      if (error instanceof GscError) return { ok: false, error: error.message };
      if (error instanceof Error && error.name === "ReadOnlyError")
        return { ok: false, error: error.message };
      console.error("Opportunities refresh failed:", error);
      return { ok: false, error: "Something went wrong. Please try again." };
    }
  },
);

export const getOverviewCards = createServerFn({ method: "GET" }).handler(
  async (): Promise<import("./server/overview-cards.server").OverviewCard[]> => {
    const user = await signedInUser();
    if (!user) return [];
    const { overviewCards } = await import("./server/overview-cards.server");
    return overviewCards(user).catch((error) => {
      console.error("Overview cards failed:", error);
      return [];
    });
  },
);
