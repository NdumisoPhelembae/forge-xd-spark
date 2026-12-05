// Server functions for the AI layer's built-in reads (no credits) and the
// write-ups people ask for (credits).
import { createServerFn } from "@tanstack/react-start";
import type { BriefWriteup, ReportSummary, WatchRead, WhyCited } from "./ai-layer";
import type { ListeningReads } from "./server/ai-layer.server";

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

type Fail = { ok: false; error: string };

/** Turns the AI layer's own errors into a message, and anything else into a safe one. */
async function failure(error: unknown, what: string): Promise<Fail> {
  const { WriteupError } = await import("./server/ai-writeups.server");
  const { CreditError } = await import("./server/ai-credits.server");
  const { ClaudeError } = await import("./server/claude.server");
  if (error instanceof WriteupError || error instanceof CreditError || error instanceof ClaudeError)
    return { ok: false, error: error.message };
  console.error(`${what} failed:`, error);
  return { ok: false, error: "That did not work. No credits were used." };
}

export const getWatchReads = createServerFn({ method: "POST" })
  .inputValidator((d: { queries: string[] }) => ({
    queries: (Array.isArray(d?.queries) ? d.queries : []).map(String).slice(0, 5),
  }))
  .handler(
    async ({ data }): Promise<{ available: boolean; reads: Record<string, WatchRead | null> }> => {
      const user = await signedInUser();
      if (!user) return { available: false, reads: {} };
      const { watchReads } = await import("./server/ai-layer.server");
      return watchReads(user, data.queries).catch((error: Error) => {
        console.warn("Watch reads failed:", error.message);
        return { available: true, reads: {} };
      });
    },
  );

export const getListeningReads = createServerFn({ method: "GET" }).handler(
  async (): Promise<ListeningReads> => {
    const empty: ListeningReads = { available: false, themes: [], pain: [], writtenAt: null };
    const user = await signedInUser();
    if (!user) return empty;
    const { listeningReads } = await import("./server/ai-layer.server");
    return listeningReads(user).catch((error: Error) => {
      console.warn("Listening reads failed:", error.message);
      return { ...empty, available: true };
    });
  },
);

export const getReportSummary = createServerFn({ method: "POST" })
  .inputValidator((d: { month: string | null; span: number }) => ({
    month: /^\d{4}-\d{2}$/.test(String(d?.month ?? "")) ? String(d.month) : null,
    span: ([1, 3, 6, 12] as const).find((x) => x === Number(d?.span)) ?? 1,
  }))
  .handler(
    async ({
      data,
    }): Promise<{ available: boolean; summary: ReportSummary | null; pending: boolean }> => {
      const user = await signedInUser();
      if (!user) return { available: false, summary: null, pending: false };
      const { reportSummary } = await import("./server/ai-layer.server");
      return reportSummary(user, data.month, data.span).catch((error: Error) => {
        console.warn("Report summary failed:", error.message);
        return { available: true, summary: null, pending: false };
      });
    },
  );

export const getBriefWriteup = createServerFn({ method: "POST" })
  .inputValidator((d: { briefId: number }) => ({ briefId: Number(d?.briefId) }))
  .handler(async ({ data }): Promise<{ writeup: BriefWriteup; markdown: string } | null> => {
    const user = await signedInUser();
    if (!user || !Number.isFinite(data.briefId)) return null;
    const { savedBriefWriteup } = await import("./server/ai-writeups.server");
    return savedBriefWriteup(user, data.briefId).catch(() => null);
  });

export const writeBriefWriteup = createServerFn({ method: "POST" })
  .inputValidator((d: { briefId: number }) => ({ briefId: Number(d?.briefId) }))
  .handler(
    async ({
      data,
    }): Promise<{ ok: true; writeup: BriefWriteup; markdown: string; credits: number } | Fail> => {
      const user = await signedInUser();
      if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
      const { briefWriteup } = await import("./server/ai-writeups.server");
      try {
        return { ok: true, ...(await briefWriteup(user, data.briefId)) };
      } catch (error) {
        return failure(error, "Brief write-up");
      }
    },
  );

export const writeWhyCited = createServerFn({ method: "POST" })
  .inputValidator((d: { questionId: number; platform: string; myUrl?: string | null }) => ({
    questionId: Number(d?.questionId),
    platform: String(d?.platform ?? ""),
    myUrl: d?.myUrl ? String(d.myUrl).slice(0, 500) : null,
  }))
  .handler(async ({ data }): Promise<{ ok: true; result: WhyCited; credits: number } | Fail> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { whyCited } = await import("./server/ai-writeups.server");
    try {
      return { ok: true, ...(await whyCited(user, data)) };
    } catch (error) {
      return failure(error, "Why cited");
    }
  });

export const writeReviewReply = createServerFn({ method: "POST" })
  .inputValidator((d: { reviewId: number }) => ({ reviewId: Number(d?.reviewId) }))
  .handler(async ({ data }): Promise<{ ok: true; reply: string; credits: number } | Fail> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { reviewReply } = await import("./server/ai-writeups.server");
    try {
      return { ok: true, ...(await reviewReply(user, data.reviewId)) };
    } catch (error) {
      return failure(error, "Review reply");
    }
  });

/** Whether AI runs for this account: a paid plan and AI set up. */
export const getAiStatus = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ on: boolean }> => {
    const user = await signedInUser();
    if (!user) return { on: false };
    const { aiOn } = await import("./server/ai-layer.server");
    return { on: await aiOn(user).catch(() => false) };
  },
);
