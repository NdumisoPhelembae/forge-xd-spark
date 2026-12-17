// Server functions for the live Search Console connection in /app.
import { createServerFn } from "@tanstack/react-start";
import type { Property } from "./server/search-console.server";
import type { StoredData } from "./server/google-data-purge.server";

export type GscState = {
  available: boolean;
  connected: boolean;
  property: string | null;
  lastRefresh: string | null;
  nextRefresh: string | null;
  canRefreshNow: boolean;
  /** Free: live updates left this month; null on plans with weekly updates. */
  pullsLeft: number | null;
  /** The Google account that granted Search Console, when it differs from the sign in it still shows. */
  googleEmail?: string | null;
  /** The first day of Search Console data saved for this site. */
  historyFrom?: string | null;
  /** While not connected: what is still saved, paused links and any deletion date. */
  stored?: StoredData | null;
  /** The owner lets ForgeXD see their Search Console numbers to help them. Null for others. */
  supportAccess?: boolean | null;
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
    const { googleEmails } = await import("./server/accounts.server");
    const emails = connected ? await googleEmails(user.id).catch(() => null) : null;
    const now = new Date();
    return {
      available,
      connected,
      property: site?.gsc_property ?? null,
      lastRefresh: last?.toISOString() ?? null,
      // Free updates automatically every 30 days (Ndumiso, 4 December 2026); its one live pull
      // a month only covers the first report after connecting.
      nextRefresh: last
        ? new Date(
            last.getTime() + (user.plan === "free" ? 30 : gsc.REFRESH_DAYS) * day,
          ).toISOString()
        : null,
      // Paid plans update automatically every week, and by hand once a day.
      canRefreshNow:
        user.plan === "free"
          ? !last && (pullsLeft ?? 0) > 0
          : !last || Date.now() - last.getTime() > gsc.MANUAL_REFRESH_HOURS * 60 * 60 * 1000,
      pullsLeft,
      googleEmail: emails?.searchConsole ?? null,
      supportAccess:
        user.role === "owner"
          ? Boolean(
              (
                await (
                  await import("./server/db.server")
                ).first<{ s: unknown }>("SELECT support_access_at AS s FROM users WHERE id = ?", [
                  user.id,
                ])
              )?.s,
            )
          : null,
      stored:
        !connected && user.role === "owner"
          ? await (
              await import("./server/google-data-purge.server")
            )
              .storedData(user.id)
              .catch(() => null)
          : null,
      historyFrom: site
        ? await (
            await import("./server/gsc-archive.server")
          )
            .archiveStart(Number(site.id))
            .catch(() => null)
        : null,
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
    if (
      last &&
      planFor(user.plan).limits.livePullsPerMonth === null &&
      Date.now() - last.getTime() < gsc.MANUAL_REFRESH_HOURS * 60 * 60 * 1000
    ) {
      return {
        ok: false,
        error:
          "Your data was updated in the last 24 hours. Search Console's data changes once a day, so you can update again tomorrow.",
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

/**
 * The owner lets ForgeXD see their Search Console numbers to help them, or stops
 * it. Google's rules require this before anyone at ForgeXD may look at them.
 */
export const setSupportAccess = createServerFn({ method: "POST" })
  .inputValidator((d: { on: boolean }) => ({ on: d?.on === true }))
  .handler(async ({ data }): Promise<GscResult> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    if (user.role !== "owner") return { ok: false, error: "Only the account owner can do that." };
    const { exec } = await import("./server/db.server");
    await exec(
      `UPDATE users SET support_access_at = ${data.on ? "UTC_TIMESTAMP()" : "NULL"} WHERE id = ?`,
      [user.id],
    );
    const { logAction } = await import("./server/activity.server");
    await logAction(user.id, data.on ? "support_on" : "support_off");
    return { ok: true };
  });

/** The owner's delete button for saved Search Console data (only while disconnected). */
export const deleteGscData = createServerFn({ method: "POST" }).handler(
  async (): Promise<GscResult> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    if (user.role !== "owner") return { ok: false, error: "Only the account owner can do that." };
    const purge = await import("./server/google-data-purge.server");
    try {
      await purge.deleteSearchConsoleData(user.id);
      return { ok: true };
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Disconnect"))
        return { ok: false, error: error.message };
      console.error("Deleting Search Console data failed:", error);
      return { ok: false, error: "The data could not be deleted. Please try again." };
    }
  },
);

/** Turns shared report links back on after Search Console was disconnected. */
export const resumeGscLinks = createServerFn({ method: "POST" }).handler(
  async (): Promise<GscResult> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    if (user.role !== "owner") return { ok: false, error: "Only the account owner can do that." };
    const purge = await import("./server/google-data-purge.server");
    await purge.resumeShares(user.id);
    return { ok: true };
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
