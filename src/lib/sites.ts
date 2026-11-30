// Server functions for the site switcher in /app.
import { createServerFn } from "@tanstack/react-start";
import type { SiteSummary } from "./server/sites.server";

export type SitesState = {
  sites: SiteSummary[];
  activeId: number | null;
  limit: number;
};

type Result = { ok: true } | { ok: false; error: string };

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

async function run(task: () => Promise<unknown>): Promise<Result> {
  try {
    await task();
    return { ok: true };
  } catch (error) {
    const { SiteError } = await import("./server/sites.server");
    if (error instanceof SiteError) return { ok: false, error: error.message };
    if (error instanceof Error && error.name === "ReadOnlyError")
      return { ok: false, error: error.message };
    console.error("Site change failed:", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

function siteId(data: unknown): number {
  const id = Number((data as Record<string, unknown> | null)?.["siteId"]);
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

export const getSitesState = createServerFn({ method: "GET" }).handler(
  async (): Promise<SitesState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { listSites, activeSiteId } = await import("./server/sites.server");
    const { siteLimit } = await import("./server/addons.server");
    const [sites, activeId, limit] = await Promise.all([
      listSites(user.id),
      activeSiteId(user.id),
      siteLimit(user.id, user.plan),
    ]);
    return { sites, activeId, limit };
  },
);

export const switchSite = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => ({ siteId: siteId(data) }))
  .handler(async ({ data }): Promise<Result> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { setActiveSite } = await import("./server/sites.server");
    return run(() => setActiveSite(user.id, data.siteId));
  });

export const createSite = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => {
    const url = (data as Record<string, unknown> | null)?.["url"];
    return { url: typeof url === "string" ? url.slice(0, 300) : "" };
  })
  .handler(async ({ data }): Promise<Result> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { addSite } = await import("./server/sites.server");
    return run(() => addSite(user.id, user.plan, data.url));
  });

export const deleteSite = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => ({ siteId: siteId(data) }))
  .handler(async ({ data }): Promise<Result> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { removeSite } = await import("./server/sites.server");
    return run(() => removeSite(user.id, data.siteId));
  });
