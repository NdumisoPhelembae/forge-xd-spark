// Server functions for the Visibility Gap report in /app.
import { createServerFn } from "@tanstack/react-start";
import type { StoredGapReport } from "./server/reports.server";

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
    console.error("Visibility Gap report failed:", error);
    return { ok: false, error: "Something went wrong saving your report. Please try again." };
  }
}

export const getGapReport = createServerFn({ method: "GET" }).handler(
  async (): Promise<StoredGapReport | null> => {
    const user = await currentUser();
    if (!user) return null;
    const { latestGapReport } = await import("./server/reports.server");
    return latestGapReport(user.id);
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
