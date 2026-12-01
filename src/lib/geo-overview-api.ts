// Server functions for the GEO tab: AI visibility (seen, mentioned, visited)
// and the site scan, joined page by page.
import { createServerFn } from "@tanstack/react-start";
import type { CitationPage, PagePick } from "./server/citation.server";
import type { StoredScan } from "./server/geo-scan.server";
import type { StoredImpressions } from "./server/ai-impressions.server";
import type { StoredMentions } from "./server/ai-mentions.server";
import type { PageRow, SiteScan } from "./ai-visibility";

export type AiVisitsSummary =
  | {
      status: "ready";
      period: string;
      now: number;
      before: number;
      byAssistant: Array<{ assistant: string; sessions: number }>;
    }
  | { status: "connect" }
  | { status: "soon" };

export type GeoOverview = {
  siteUrl: string | null;
  scanAvailable: boolean;
  autoPick: boolean;
  scansLeft: { limit: number; left: number } | null;
  scan: StoredScan | null;
  impressions: StoredImpressions | null;
  mentions: {
    available: boolean;
    configured: boolean;
    canCheck: boolean;
    stored: StoredMentions | null;
  };
  visits: AiVisitsSummary;
  pages: PageRow[];
};

type Fail = { ok: false; error: string };

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

async function explain(error: unknown): Promise<Fail> {
  const { CitationError } = await import("./server/citation.server");
  const { DfsError } = await import("./server/dataforseo.server");
  if (error instanceof CitationError || error instanceof DfsError)
    return { ok: false, error: error.message };
  if (error instanceof Error && error.name === "ReadOnlyError")
    return { ok: false, error: error.message };
  console.error("GEO failed:", error);
  return { ok: false, error: "Something went wrong. Please try again." };
}

const SESSION_ENDED: Fail = { ok: false, error: "Your session ended. Please sign in again." };

export const getGeoOverview = createServerFn({ method: "GET" }).handler(
  async (): Promise<GeoOverview | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { overviewFor } = await import("./server/geo-overview.server");
    return overviewFor(user);
  },
);

export const startGeoScan = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => {
    const list = (data as Record<string, unknown> | null)?.["pages"];
    return {
      pages: Array.isArray(list)
        ? list.slice(0, 10).map((a) => String(a ?? "").slice(0, 2048))
        : [],
    };
  })
  .handler(
    async ({
      data,
    }): Promise<{ ok: true; id: number; pages: CitationPage[]; pick: PagePick } | Fail> => {
      const user = await signedInUser();
      if (!user) return SESSION_ENDED;
      try {
        const { startScan } = await import("./server/geo-scan.server");
        return { ok: true, ...(await startScan(user, data.pages)) };
      } catch (error) {
        return explain(error);
      }
    },
  );

export const saveGeoScan = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => {
    const d = (data ?? {}) as Record<string, unknown>;
    return { id: Number(d["id"]), pages: d["pages"] };
  })
  .handler(async ({ data }): Promise<{ ok: true; scan: SiteScan } | Fail> => {
    const user = await signedInUser();
    if (!user) return SESSION_ENDED;
    try {
      const { saveScan } = await import("./server/geo-scan.server");
      return { ok: true, scan: (await saveScan(user, data.id, data.pages)).scan };
    } catch (error) {
      return explain(error);
    }
  });

export const uploadAiImpressions = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => (data ?? {}) as Record<string, unknown>)
  .handler(async ({ data }): Promise<{ ok: true } | Fail> => {
    const user = await signedInUser();
    if (!user) return SESSION_ENDED;
    const { activeSiteId } = await import("./server/sites.server");
    const siteId = await activeSiteId(user.id);
    if (!siteId) return { ok: false, error: "Add a site first." };
    try {
      const { saveImpressions } = await import("./server/ai-impressions.server");
      await saveImpressions(siteId, data);
      return { ok: true };
    } catch (error) {
      if (
        error instanceof Error &&
        error.name !== "ReadOnlyError" &&
        /No impressions/.test(error.message)
      )
        return { ok: false, error: error.message };
      return explain(error);
    }
  });

export const checkAiMentions = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ ok: true } | Fail> => {
    const user = await signedInUser();
    if (!user) return SESSION_ENDED;
    const { activeSiteId } = await import("./server/sites.server");
    const siteId = await activeSiteId(user.id);
    if (!siteId) return { ok: false, error: "Add a site first." };
    try {
      const mod = await import("./server/ai-mentions.server");
      if (!(await mod.canCheckNow(siteId)))
        return {
          ok: false,
          error: "Mentions were checked this week. They change slowly; check again next week.",
        };
      await mod.checkMentions(user, siteId);
      return { ok: true };
    } catch (error) {
      return explain(error);
    }
  },
);
