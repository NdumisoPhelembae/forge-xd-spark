// Server function for the All sites tab.
import { createServerFn } from "@tanstack/react-start";
import type { AllSitesState } from "./server/all-sites.server";

export const getAllSites = createServerFn({ method: "GET" }).handler(
  async (): Promise<AllSitesState | null> => {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
    const user = await userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
    if (!user) return null;
    const { allSitesState } = await import("./server/all-sites.server");
    try {
      return await allSitesState(user);
    } catch (error) {
      console.error("All sites failed:", error);
      return null;
    }
  },
);
