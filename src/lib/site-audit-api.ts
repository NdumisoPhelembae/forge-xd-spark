// Server functions for the Site audit tab in /app.
import { createServerFn } from "@tanstack/react-start";
import type { AuditState, CrawlSummary } from "./server/site-audit.server";

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

export const getAuditState = createServerFn({ method: "GET" }).handler(
  async (): Promise<AuditState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { auditState } = await import("./server/site-audit.server");
    return auditState(user);
  },
);

export const startSiteCrawl = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ ok: true } | { ok: false; error: string }> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const mod = await import("./server/site-audit.server");
    try {
      await mod.startCrawl(user);
      return { ok: true };
    } catch (error) {
      if (error instanceof mod.AuditError) return { ok: false, error: error.message };
      if (error instanceof Error && error.name === "ReadOnlyError")
        return { ok: false, error: error.message };
      console.error("Starting a crawl failed:", error);
      return { ok: false, error: "Something went wrong. Please try again." };
    }
  },
);

export const getCrawlProgress = createServerFn({ method: "GET" }).handler(
  async (): Promise<CrawlSummary | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const mod = await import("./server/site-audit.server");
    try {
      return await mod.crawlProgress(user);
    } catch {
      return null;
    }
  },
);

/** Marks pages as not meant for search, or brings them back into the audit. */
export const setAuditSkip = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => {
    const d = (data ?? {}) as Record<string, unknown>;
    return { pattern: String(d["pattern"] ?? "").slice(0, 200), remove: d["remove"] === true };
  })
  .handler(async ({ data }): Promise<{ ok: true } | { ok: false; error: string }> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const mod = await import("./server/site-audit.server");
    try {
      await mod.setSkip(user, data.pattern, data.remove);
      return { ok: true };
    } catch (error) {
      if (error instanceof mod.AuditError) return { ok: false, error: error.message };
      if (error instanceof Error && error.name === "ReadOnlyError")
        return { ok: false, error: error.message };
      console.error("Skipping audit pages failed:", error);
      return { ok: false, error: "Something went wrong. Please try again." };
    }
  });
