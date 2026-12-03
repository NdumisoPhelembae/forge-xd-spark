// Server functions for the gap tracker and content calendar in /app.
import { createServerFn } from "@tanstack/react-start";
import type { CalendarItem, LogEntry } from "./gaps";
import type { Inventory, PageResult } from "./server/gaps.server";

export type GapsState = {
  available: boolean;
  siteUrl: string | null;
  log: LogEntry[];
  calendar: CalendarItem[];
  inventory: Omit<Inventory, "pages">;
  liveConnected: boolean;
  /** The site's topic clusters, to tag calendar items with. */
  clusters: Array<{ id: number; name: string }>;
  /** Ready content briefs by keyword, so a calendar item can point to its brief. */
  briefs: Record<string, number>;
};

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

async function run<T extends object>(
  task: (user: { id: number; plan: import("./plans").PlanId }) => Promise<T>,
): Promise<Result<T>> {
  const user = await signedInUser();
  if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
  try {
    return { ok: true, ...(await task(user)) };
  } catch (error) {
    const { GapError } = await import("./server/gaps.server");
    if (error instanceof GapError) return { ok: false, error: error.message };
    const { GscError } = await import("./server/search-console.server");
    if (error instanceof GscError) return { ok: false, error: error.message };
    if (error instanceof Error && error.name === "ReadOnlyError")
      return { ok: false, error: error.message };
    console.error("Gap tracker failed:", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const idOf = (data: unknown) => {
  const n = Number((data as Record<string, unknown> | null)?.["id"]);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};
const withEntry = (data: unknown) => ({
  id: idOf(data),
  entry: (data as Record<string, unknown> | null)?.["entry"] ?? null,
});

export const getGapsState = createServerFn({ method: "GET" }).handler(
  async (): Promise<GapsState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const mod = await import("./server/gaps.server");
    const { activeSiteId } = await import("./server/sites.server");
    const { first } = await import("./server/db.server");
    const siteId = await activeSiteId(user.id);
    const site = siteId
      ? await first<{ url: string; gsc_property: string | null }>(
          "SELECT url, gsc_property FROM sites WHERE id = ?",
          [siteId],
        )
      : null;
    const empty = { fetchedAt: null, note: "" };
    if (!mod.gapsAvailable(user.plan) || !site) {
      return {
        available: mod.gapsAvailable(user.plan),
        siteUrl: site?.url ?? null,
        log: [],
        calendar: [],
        inventory: empty,
        liveConnected: false,
        clusters: [],
        briefs: {},
      };
    }
    const sc = await import("./server/search-console.server");
    const { rows } = await import("./server/db.server");
    const [log, calendar, inventory, connected, clusters, briefs] = await Promise.all([
      mod.listLog(user),
      mod.listCalendar(user),
      mod.inventoryState(user),
      sc.isConnected(user.id),
      rows<{ id: number; name: string }>(
        "SELECT id, name FROM clusters WHERE site_id = ? ORDER BY name",
        [siteId],
      ).catch(() => []),
      rows<{ id: number; keyword: string }>(
        "SELECT id, keyword FROM content_briefs WHERE site_id = ? AND status = 'ready'",
        [siteId],
      ).catch(() => []),
    ]);
    return {
      available: true,
      siteUrl: site.url,
      log,
      calendar,
      inventory: { fetchedAt: inventory.fetchedAt, note: inventory.note },
      liveConnected: Boolean(connected && site.gsc_property),
      clusters: clusters.map((c) => ({ id: Number(c.id), name: c.name })),
      briefs: Object.fromEntries(briefs.map((b) => [b.keyword.toLowerCase(), Number(b.id)])),
    };
  },
);

export const saveLogEntry = createServerFn({ method: "POST" })
  .inputValidator(withEntry)
  .handler(async ({ data }): Promise<Result<{ entry?: LogEntry }>> =>
    run(async (user) => {
      const mod = await import("./server/gaps.server");
      if (data.id) {
        await mod.updateLog(user, data.id, data.entry);
        return {};
      }
      return { entry: await mod.addLog(user, data.entry) };
    }),
  );

export const removeLogEntry = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => ({ id: idOf(data) }))
  .handler(async ({ data }): Promise<Result> =>
    run(async (user) => {
      const mod = await import("./server/gaps.server");
      await mod.deleteLog(user, data.id);
      return {};
    }),
  );

export const saveCalendarItem = createServerFn({ method: "POST" })
  .inputValidator(withEntry)
  .handler(async ({ data }): Promise<Result> =>
    run(async (user) => {
      const mod = await import("./server/gaps.server");
      if (data.id) await mod.updateCalendar(user, data.id, data.entry);
      else await mod.addCalendar(user, data.entry);
      return {};
    }),
  );

export const removeCalendarItem = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => ({ id: idOf(data) }))
  .handler(async ({ data }): Promise<Result> =>
    run(async (user) => {
      const mod = await import("./server/gaps.server");
      await mod.deleteCalendar(user, data.id);
      return {};
    }),
  );

export const rereadSitemap = createServerFn({ method: "POST" }).handler(
  async (): Promise<Result<{ note: string }>> =>
    run(async (user) => {
      const mod = await import("./server/gaps.server");
      const inv = await mod.refreshInventory(user);
      return { note: inv.note };
    }),
);

export const getPublishedResults = createServerFn({ method: "POST" }).handler(
  async (): Promise<
    Result<{ startDate: string; endDate: string; results: Record<number, PageResult | null> }>
  > =>
    run(async (user) => {
      const mod = await import("./server/gaps.server");
      return mod.publishedResults(user);
    }),
);
