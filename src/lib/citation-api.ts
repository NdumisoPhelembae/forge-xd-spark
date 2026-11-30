// Server functions for the Citation Readiness tab in /app.
import { createServerFn } from "@tanstack/react-start";
import type {
  CitationPage,
  CitationPoint,
  PagePick,
  StoredCitation,
} from "./server/citation.server";
import type { CitationResult } from "./citation";

/**
 * Proof next to the score: visits from AI assistants, from Google Analytics.
 * "soon" until Analytics opens to the account (Google's review), "connect" when
 * it is open but not connected for this site.
 */
export type AiVisits =
  | {
      status: "ready";
      period: string;
      now: number;
      before: number;
      byAssistant: Array<{ assistant: string; sessions: number }>;
    }
  | { status: "connect" }
  | { status: "soon" };

export type CitationState = {
  available: boolean;
  siteUrl: string | null;
  latest: StoredCitation | null;
  history: CitationPoint[];
  /** Assessments left this month on plans with a monthly allowance. */
  left: { limit: number; left: number } | null;
  /** Whether top pages can be picked for the user (Search Console or a site audit). */
  autoPick: boolean;
  aiVisits: AiVisits;
};

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

async function failure(error: unknown): Promise<{ ok: false; error: string }> {
  const { CitationError } = await import("./server/citation.server");
  if (error instanceof CitationError) return { ok: false, error: error.message };
  if (error instanceof Error && error.name === "ReadOnlyError")
    return { ok: false, error: error.message };
  console.error("Citation Readiness failed:", error);
  return { ok: false, error: "Something went wrong. Please try again." };
}

const SESSION_ENDED = { ok: false as const, error: "Your session ended. Please sign in again." };

export const getCitationState = createServerFn({ method: "GET" }).handler(
  async (): Promise<CitationState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const mod = await import("./server/citation.server");
    const { activeSiteId } = await import("./server/sites.server");
    const { first } = await import("./server/db.server");
    const siteId = await activeSiteId(user.id);
    const site = siteId
      ? await first<{ url: string }>("SELECT url FROM sites WHERE id = ?", [siteId])
      : null;
    const available = mod.citationAvailable(user.plan);
    if (!available)
      return {
        available,
        siteUrl: site?.url ?? null,
        latest: null,
        history: [],
        left: null,
        autoPick: false,
        aiVisits: { status: "soon" },
      };
    const { planFor } = await import("./plans");
    const { usageFor } = await import("./server/usage.server");
    const limit = planFor(user.plan).limits.citationPerMonth;
    const left =
      limit === null
        ? null
        : { limit, left: Math.max(0, limit - (await usageFor(user.id, "citation"))) };
    const [latest, history] = await Promise.all([
      mod.latestCitation(user.id),
      mod.citationHistory(user.id),
    ]);
    const autoPick = siteId
      ? Boolean(
          await first(
            `SELECT 1 AS ok FROM sites s WHERE s.id = ? AND (s.gsc_property IS NOT NULL
               OR EXISTS (SELECT 1 FROM site_pages p WHERE p.site_id = s.id))`,
            [siteId],
          ),
        )
      : false;
    let aiVisits: AiVisits = { status: "soon" };
    const ga4 = await import("./server/analytics.server");
    if (ga4.analyticsOpen(user.email, user.plan)) {
      const state = await ga4.analyticsState(user, siteId).catch(() => null);
      const r = state?.report;
      aiVisits = r
        ? {
            status: "ready",
            period: `${r.start} to ${r.end}`,
            now: r.ai.sessions,
            before: r.ai.prevSessions,
            byAssistant: r.ai.byAssistant.map((a) => ({
              assistant: a.assistant,
              sessions: a.sessions,
            })),
          }
        : { status: "connect" };
    }
    return { available, siteUrl: site?.url ?? null, latest, history, left, autoPick, aiVisits };
  },
);

export const startCitationRun = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => {
    const list = (data as Record<string, unknown> | null)?.["articles"];
    return {
      articles: Array.isArray(list)
        ? list.slice(0, 10).map((a) => String(a ?? "").slice(0, 2048))
        : [],
    };
  })
  .handler(
    async ({
      data,
    }): Promise<
      { ok: true; id: number; pages: CitationPage[]; pick: PagePick } | { ok: false; error: string }
    > => {
      const user = await signedInUser();
      if (!user) return SESSION_ENDED;
      try {
        const { startCitation } = await import("./server/citation.server");
        return { ok: true, ...(await startCitation(user, data.articles)) };
      } catch (error) {
        return failure(error);
      }
    },
  );

export const saveCitationRun = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => {
    const d = (data ?? {}) as Record<string, unknown>;
    return { id: Number(d["id"]), pages: d["pages"], home: d["home"], answers: d["answers"] };
  })
  .handler(
    async ({
      data,
    }): Promise<{ ok: true; result: CitationResult } | { ok: false; error: string }> => {
      const user = await signedInUser();
      if (!user) return SESSION_ENDED;
      try {
        const { saveCitation } = await import("./server/citation.server");
        const saved = await saveCitation(user, data.id, data);
        return { ok: true, result: saved.result };
      } catch (error) {
        return failure(error);
      }
    },
  );
