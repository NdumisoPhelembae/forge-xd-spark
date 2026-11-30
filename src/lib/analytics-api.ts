// Server functions for the Analytics tab in /app (Google Analytics 4).
import { createServerFn } from "@tanstack/react-start";
import type { AnalyticsState, Ga4Property } from "./server/analytics.server";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

async function run<T extends object>(
  ownerOnly: boolean,
  task: (
    user: NonNullable<Awaited<ReturnType<typeof signedInUser>>>,
    mod: typeof import("./server/analytics.server"),
    siteId: number,
  ) => Promise<T>,
): Promise<Result<T>> {
  const user = await signedInUser();
  if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
  const mod = await import("./server/analytics.server");
  if (!mod.analyticsOpen(user.email, user.plan)) return { ok: false, error: "Not available." };
  if (ownerOnly && user.role !== "owner")
    return { ok: false, error: "Only the account owner can change the Analytics connection." };
  const { activeSiteId } = await import("./server/sites.server");
  const siteId = await activeSiteId(user.id);
  if (!siteId) return { ok: false, error: "Add a site first." };
  try {
    return { ok: true, ...(await task(user, mod, siteId)) };
  } catch (error) {
    if (error instanceof mod.AnalyticsError) {
      // Missing Analytics access: drop it so the tab offers Connect again.
      if (error.code === "reconnect")
        await mod.forgetAnalyticsScope(user.id).catch(() => undefined);
      return { ok: false, error: error.message };
    }
    if (error instanceof Error && error.name === "ReadOnlyError")
      return { ok: false, error: error.message };
    console.error("Analytics failed:", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

export const getAnalyticsState = createServerFn({ method: "GET" }).handler(
  async (): Promise<AnalyticsState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { analyticsState } = await import("./server/analytics.server");
    const { activeSiteId } = await import("./server/sites.server");
    return analyticsState(user, await activeSiteId(user.id));
  },
);

export const listAnalyticsProperties = createServerFn({ method: "POST" }).handler(
  async (): Promise<Result<{ properties: Ga4Property[] }>> =>
    run(true, async (user, mod) => ({ properties: await mod.listGa4Properties(user.id) })),
);

export const chooseAnalyticsProperty = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => {
    const p = String((d as Record<string, unknown> | null)?.["property"] ?? "");
    return { property: /^properties\/\d{1,20}$/.test(p) ? p : "" };
  })
  .handler(async ({ data }): Promise<Result> =>
    run(true, async (user, mod, siteId) => {
      if (!data.property) throw new mod.AnalyticsError("Choose a property.");
      await mod.chooseGa4Property(user.id, siteId, data.property);
      return {};
    }),
  );

export const updateAnalytics = createServerFn({ method: "POST" }).handler(
  async (): Promise<Result> =>
    run(false, async (user, mod, siteId) => {
      await mod.updateNow(user.id, siteId);
      return {};
    }),
);

export const disconnectAnalytics = createServerFn({ method: "POST" }).handler(
  async (): Promise<Result> =>
    run(true, async (user, mod) => {
      await mod.disconnectAnalytics(user.id);
      return {};
    }),
);
