// Server functions for the intelligence layer on each tab.
import { createServerFn } from "@tanstack/react-start";
import type { Insight, Turn } from "./server/insight.server";

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

export type InsightState = {
  available: boolean;
  insight: Insight | null;
  writtenAt: string | null;
  pending: boolean;
};

export const getInsight = createServerFn({ method: "GET" })
  .inputValidator((d: { tab: string }) => d)
  .handler(async ({ data }): Promise<InsightState> => {
    const none = { available: false, insight: null, writtenAt: null, pending: false };
    const user = await signedInUser();
    if (!user) return none;
    const { claudeConfigured } = await import("./server/claude.server");
    const { aiAvailable } = await import("./ai-credits");
    const { planFor } = await import("./plans");
    if (!claudeConfigured() || !aiAvailable(planFor(user.plan).id)) return none;
    const { insightFor } = await import("./server/insight.server");
    try {
      return { available: true, ...(await insightFor(user, String(data.tab))) };
    } catch (error) {
      console.warn("Insight failed:", (error as Error).message);
      return { available: true, insight: null, writtenAt: null, pending: false };
    }
  });

export const askAboutTab = createServerFn({ method: "POST" })
  .inputValidator((d: { tab: string; question: string; history: Turn[] }) => d)
  .handler(
    async ({
      data,
    }): Promise<{ ok: true; answer: string; credits: number } | { ok: false; error: string }> => {
      const user = await signedInUser();
      if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
      const mod = await import("./server/insight.server");
      const { CreditError } = await import("./server/ai-credits.server");
      const { ClaudeError } = await import("./server/claude.server");
      try {
        const r = await mod.askTab(
          user,
          String(data.tab),
          String(data.question ?? ""),
          Array.isArray(data.history) ? data.history : [],
        );
        return { ok: true, ...r };
      } catch (error) {
        if (
          error instanceof mod.InsightError ||
          error instanceof CreditError ||
          error instanceof ClaudeError
        )
          return { ok: false, error: error.message };
        console.error("Ask about this failed:", error);
        return { ok: false, error: "That did not work. No credits were used." };
      }
    },
  );
