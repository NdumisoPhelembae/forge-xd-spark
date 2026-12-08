// Server functions for the Bing Webmaster Tools connection.
import { createServerFn } from "@tanstack/react-start";
import type { BingCrawl, BingState } from "./server/bing.server";

async function currentUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

export const getBing = createServerFn({ method: "GET" }).handler(
  async (): Promise<(BingState & { owner: boolean }) | null> => {
    const user = await currentUser();
    if (!user) return null;
    const { bingState } = await import("./server/bing.server");
    const { activeSiteId } = await import("./server/sites.server");
    try {
      // The connection belongs to the account owner; team members see its data.
      const ownerId = user.workspace?.ownerId ?? user.id;
      return {
        ...(await bingState(ownerId, await activeSiteId(user.id))),
        owner: user.role === "owner",
      };
    } catch (error) {
      console.error("Bing state failed:", error);
      return null;
    }
  },
);

export const disconnectBingFn = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ ok: boolean }> => {
    const user = await currentUser();
    if (!user || user.role !== "owner") return { ok: false };
    const { disconnectBing } = await import("./server/bing.server");
    await disconnectBing(user.id);
    return { ok: true };
  },
);

export const rematchBing = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ ok: boolean; matched: number }> => {
    const user = await currentUser();
    if (!user || user.role !== "owner") return { ok: false, matched: 0 };
    const bing = await import("./server/bing.server");
    try {
      const matched = await bing.matchSites(user.id);
      void bing.syncDue(10).catch(() => undefined);
      return { ok: true, matched };
    } catch {
      return { ok: false, matched: 0 };
    }
  },
);

export const submitToBing = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ ok: true; sent: number } | { ok: false; error: string }> => {
    const user = await currentUser();
    if (!user || user.role !== "owner")
      return { ok: false, error: "Only the account owner can submit pages." };
    const bing = await import("./server/bing.server");
    const { activeSiteId } = await import("./server/sites.server");
    const siteId = await activeSiteId(user.id);
    if (!siteId) return { ok: false, error: "Add a site first." };
    try {
      return { ok: true, sent: await bing.submitMissing(user.id, siteId) };
    } catch (error) {
      if (error instanceof bing.BingError) return { ok: false, error: error.message };
      console.error("Submitting to Bing failed:", error);
      return { ok: false, error: "Bing did not accept the pages just now. Try again later." };
    }
  },
);

export const getBingCrawl = createServerFn({ method: "GET" }).handler(
  async (): Promise<BingCrawl | null> => {
    const user = await currentUser();
    if (!user) return null;
    const { bingCrawl } = await import("./server/bing.server");
    const { activeSiteId } = await import("./server/sites.server");
    const siteId = await activeSiteId(user.id);
    return siteId ? bingCrawl(siteId).catch(() => null) : null;
  },
);
