// Server functions for the Visibility Gap report in /app.
import { createServerFn } from "@tanstack/react-start";
import type { HistoryPoint, StoredGapReport } from "./server/reports.server";
import type { PlanId } from "./plans";

export type GapResult = { ok: true } | { ok: false; error: string };

async function currentUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

async function run(task: () => Promise<void>): Promise<GapResult> {
  const { ReportError } = await import("./server/reports.server");
  try {
    await task();
    return { ok: true };
  } catch (error) {
    if (error instanceof ReportError) return { ok: false, error: error.message };
    if (error instanceof Error && error.name === "ReadOnlyError")
      return { ok: false, error: error.message };
    console.error("Visibility Gap report failed:", error);
    return { ok: false, error: "Something went wrong saving your report. Please try again." };
  }
}

/** Adds Google Ads cost per click (paid plans) to a report before it is served. */
async function withCpc(
  report: StoredGapReport | null,
  user: { id: number; email: string; plan: PlanId },
): Promise<StoredGapReport | null> {
  if (!report) return null;
  const { plan } = user;
  const { cpcBefore, cpcMap, cpcState, gapSerpFeatures, lastGapCheck } =
    await import("./server/gap-cpc.server");
  const cpcs = await cpcMap(report, plan);
  const before = await cpcBefore(report, plan);
  const serp = await gapSerpFeatures(report, plan).catch(() => undefined);
  // Only a ForgeXD admin is sent the date of the last Google check.
  const { isAdmin } = await import("./server/admin.server");
  const lastCheck = isAdmin(user.email)
    ? await lastGapCheck(report, plan).catch(() => undefined)
    : undefined;
  const { leadsFor } = await import("./server/missed-leads.server");
  const leads = await leadsFor(user, { ...report, ...(cpcs ? { cpcs } : {}) }).catch((error) => {
    console.error("Missed leads failed:", error);
    return undefined;
  });
  return {
    ...report,
    ...(serp ? { serp } : {}),
    ...(lastCheck ? { lastCheck } : {}),
    ...(leads ? { leads } : {}),
    ...(cpcs ? { cpcs } : {}),
    ...(before && Object.keys(before).length ? { cpcsBefore: before } : {}),
    cpc: await cpcState(report, plan),
  };
}

export const getGapReport = createServerFn({ method: "GET" }).handler(
  async (): Promise<StoredGapReport | null> => {
    const user = await currentUser();
    if (!user) return null;
    const { latestGapReport } = await import("./server/reports.server");
    return withCpc(await latestGapReport(user.id), user);
  },
);

export const uploadGapReport = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => {
    const d = (data ?? {}) as Record<string, unknown>;
    return { siteUrl: d["siteUrl"], settings: d["settings"], rows: d["rows"] };
  })
  .handler(async ({ data }): Promise<GapResult> => {
    const user = await currentUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { saveGapReport } = await import("./server/reports.server");
    return run(async () => {
      await saveGapReport(user.id, user.plan, data);
    });
  });

export const saveGapSettings = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => data)
  .handler(async ({ data }): Promise<GapResult> => {
    const user = await currentUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { updateGapSettings } = await import("./server/reports.server");
    return run(() => updateGapSettings(user.id, data));
  });

export const getGapHistory = createServerFn({ method: "GET" }).handler(
  async (): Promise<HistoryPoint[]> => {
    const user = await currentUser();
    if (!user) return [];
    const { gapHistory } = await import("./server/reports.server");
    return gapHistory(user.id, user.plan);
  },
);

export const getGapReportById = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => ({ id: Number((data as { id?: unknown } | null)?.id) }))
  .handler(async ({ data }): Promise<StoredGapReport | null> => {
    const user = await currentUser();
    if (!user || !Number.isInteger(data.id)) return null;
    const { gapReportById } = await import("./server/reports.server");
    return withCpc(await gapReportById(user.id, data.id), user);
  });

export const setGapCpcCountry = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => ({
    location: Number((data as { location?: unknown } | null)?.location),
  }))
  .handler(async ({ data }): Promise<GapResult> => {
    const user = await currentUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { latestGapReport } = await import("./server/reports.server");
    const cpc = await import("./server/gap-cpc.server");
    try {
      const report = await latestGapReport(user.id);
      if (!report) return { ok: false, error: "Add a Visibility Gap report first." };
      await cpc.setCpcLocation(user.plan, report.site.id, data.location, report);
      return { ok: true };
    } catch (error) {
      if (error instanceof cpc.CpcError) return { ok: false, error: error.message };
      if (error instanceof Error && error.name === "ReadOnlyError")
        return { ok: false, error: error.message };
      console.error("Saving the cost per click country failed:", error);
      return { ok: false, error: "Something went wrong. Please try again." };
    }
  });
