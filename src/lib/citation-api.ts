// Server functions for the Citation Readiness tab in /app.
import { createServerFn } from "@tanstack/react-start";
import type { CitationPage, CitationPoint, StoredCitation } from "./server/citation.server";

export type CitationState = {
  available: boolean;
  siteUrl: string | null;
  latest: StoredCitation | null;
  history: CitationPoint[];
  /** Assessments left this month on plans with a monthly allowance. */
  left: { limit: number; left: number } | null;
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
      return { available, siteUrl: site?.url ?? null, latest: null, history: [], left: null };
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
    return { available, siteUrl: site?.url ?? null, latest, history, left };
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
    }): Promise<{ ok: true; id: number; pages: CitationPage[] } | { ok: false; error: string }> => {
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
  .handler(async ({ data }): Promise<{ ok: true } | { ok: false; error: string }> => {
    const user = await signedInUser();
    if (!user) return SESSION_ENDED;
    try {
      const { saveCitation } = await import("./server/citation.server");
      await saveCitation(user, data.id, data);
      return { ok: true };
    } catch (error) {
      return failure(error);
    }
  });
