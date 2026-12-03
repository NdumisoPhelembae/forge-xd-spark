// Server functions for content briefs on the Opportunities tab.
import { createServerFn } from "@tanstack/react-start";
import type { StoredBrief } from "./server/brief.server";

export type BriefsState = {
  available: boolean;
  limit: number;
  left: number;
  briefs: StoredBrief[];
};

type Fail = { ok: false; error: string };

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

async function siteOf(userId: number) {
  const { activeSiteId } = await import("./server/sites.server");
  return activeSiteId(userId);
}

export const getBriefs = createServerFn({ method: "GET" }).handler(
  async (): Promise<BriefsState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { briefsPerMonth, briefsFor } = await import("./server/brief.server");
    const { usageFor } = await import("./server/usage.server");
    const limit = briefsPerMonth(user.plan);
    const siteId = await siteOf(user.id);
    return {
      available: limit > 0,
      limit,
      left: Math.max(0, limit - (await usageFor(user.id, "brief"))),
      briefs: siteId && limit ? await briefsFor(siteId) : [],
    };
  },
);

export const requestContentBrief = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => ({
    keyword: String((data as Record<string, unknown> | null)?.["keyword"] ?? "").slice(0, 200),
  }))
  .handler(async ({ data }): Promise<{ ok: true; brief: StoredBrief } | Fail> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const siteId = await siteOf(user.id);
    if (!siteId) return { ok: false, error: "Add a site first." };
    const mod = await import("./server/brief.server");
    try {
      return { ok: true, brief: await mod.requestBrief(user, siteId, data.keyword) };
    } catch (error) {
      if (error instanceof mod.BriefError) return { ok: false, error: error.message };
      if (error instanceof Error && error.name === "ReadOnlyError")
        return { ok: false, error: error.message };
      console.error("Content brief failed:", error);
      return { ok: false, error: "Something went wrong. Please try again." };
    }
  });

export const deleteContentBrief = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => ({
    id: Number((data as Record<string, unknown> | null)?.["id"]),
  }))
  .handler(async ({ data }): Promise<{ ok: true } | Fail> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const siteId = await siteOf(user.id);
    if (!siteId || !Number.isInteger(data.id)) return { ok: false, error: "Not found." };
    const { deleteBrief } = await import("./server/brief.server");
    await deleteBrief(siteId, data.id);
    return { ok: true };
  });

export const planBrief = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => ({
    id: Number((data as Record<string, unknown> | null)?.["id"]),
  }))
  .handler(async ({ data }): Promise<{ ok: true; calendarId: number } | Fail> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const siteId = await siteOf(user.id);
    if (!siteId || !Number.isInteger(data.id)) return { ok: false, error: "Not found." };
    const { briefToCalendar, BriefError } = await import("./server/brief.server");
    const { GapError } = await import("./server/gaps.server");
    try {
      return { ok: true, calendarId: await briefToCalendar(user, siteId, data.id) };
    } catch (error) {
      if (error instanceof BriefError || error instanceof GapError)
        return { ok: false, error: error.message };
      console.error("Planning a brief failed:", error);
      return { ok: false, error: "Something went wrong. Please try again." };
    }
  });
