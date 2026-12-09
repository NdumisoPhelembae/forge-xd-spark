// Server functions for the CTR Optimization log (SOP-003) in /app.
import { createServerFn } from "@tanstack/react-start";
import type { CtrDraft, CtrTest, RewriteStart } from "./server/ctr.server";

export type CtrState = {
  available: boolean;
  connected: boolean;
  tests: CtrTest[];
  /** Rewrites drafted by the user's AI assistant, waiting for review. */
  drafts: CtrDraft[];
  /** What a lead is worth on this site, for the Experimental lead change in money. */
  leadValue?: import("./lead-worth").LeadValue | null;
};
type Fail = { ok: false; error: string };

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

async function explain(error: unknown): Promise<Fail> {
  const { CtrError } = await import("./server/ctr.server");
  const { GscError } = await import("./server/search-console.server");
  if (error instanceof CtrError || error instanceof GscError)
    return { ok: false, error: error.message };
  if (error instanceof Error && error.name === "ReadOnlyError")
    return { ok: false, error: error.message };
  console.error("CTR Optimization failed:", error);
  return { ok: false, error: "Something went wrong. Please try again." };
}

export const getCtrState = createServerFn({ method: "GET" }).handler(
  async (): Promise<CtrState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { planFor } = await import("./plans");
    const available = planFor(user.plan).limits.ctrOptimization;
    const gsc = await import("./server/search-console.server");
    const connected = Boolean((await gsc.isConnected(user.id)) && (await gsc.liveSite(user.id)));
    if (!available) return { available, connected, tests: [], drafts: [] };
    const { listTests, listDrafts } = await import("./server/ctr.server");
    const { activeSiteId } = await import("./server/sites.server");
    const siteId = await activeSiteId(user.id);
    const { siteLeadValue } = await import("./server/lead-worth.server");
    return {
      available,
      connected,
      tests: await listTests(user.id),
      drafts: await listDrafts(user.id),
      // For the Experimental lead change in money; null shows leads only.
      leadValue: siteId ? await siteLeadValue(siteId).catch(() => null) : null,
    };
  },
);

export const prepareCtrRewrite = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => {
    const d = (data ?? {}) as Record<string, unknown>;
    return {
      keyword: String(d["keyword"] ?? "").slice(0, 300),
      page: typeof d["page"] === "string" ? d["page"].slice(0, 2048) : null,
    };
  })
  .handler(async ({ data }): Promise<{ ok: true; start: RewriteStart } | Fail> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { prepareRewrite } = await import("./server/ctr.server");
    try {
      return { ok: true, start: await prepareRewrite(user.id, user.plan, data.keyword, data.page) };
    } catch (error) {
      return explain(error);
    }
  });

export const startCtrTest = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => (data ?? {}) as Record<string, unknown>)
  .handler(async ({ data }): Promise<{ ok: true } | Fail> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { startTest } = await import("./server/ctr.server");
    try {
      await startTest(user.id, user.plan, data);
      return { ok: true };
    } catch (error) {
      return explain(error);
    }
  });

export const deleteCtrTest = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => ({ id: Number((data as { id?: unknown } | null)?.id) }))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const user = await signedInUser();
    if (!user) return { ok: false };
    const { deleteTest } = await import("./server/ctr.server");
    await deleteTest(user.id, data.id);
    return { ok: true };
  });

export const deleteCtrDraft = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => ({ id: Number((data as { id?: unknown } | null)?.id) }))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const user = await signedInUser();
    if (!user || !data.id) return { ok: false };
    const { deleteDraft } = await import("./server/ctr.server");
    await deleteDraft(user.id, data.id);
    return { ok: true };
  });

/** Three AI rewrite options that pass every check (uses credits). */
export const writeCtrOptions = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => (data ?? {}) as Record<string, unknown>)
  .handler(
    async ({
      data,
    }): Promise<
      | {
          ok: true;
          options: Array<{ title: string; meta: string; angle: string }>;
          credits: number;
        }
      | Fail
    > => {
      const user = await signedInUser();
      if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
      const mod = await import("./server/ctr-ai.server");
      const { CreditError } = await import("./server/ai-credits.server");
      const { ClaudeError } = await import("./server/claude.server");
      const s = (k: string) => (typeof data[k] === "string" ? (data[k] as string) : "");
      const n = (k: string) => (typeof data[k] === "number" ? (data[k] as number) : undefined);
      try {
        const r = await mod.writeRewrites(user, {
          keyword: s("keyword"),
          pageUrl: s("pageUrl"),
          oldTitle: s("oldTitle"),
          oldMeta: s("oldMeta"),
          position: n("position"),
          ctr: n("ctr"),
          expectedCtr: n("expectedCtr") ?? null,
          impressions: n("impressions"),
        });
        return { ok: true, ...r };
      } catch (error) {
        if (
          error instanceof mod.CtrAiError ||
          error instanceof CreditError ||
          error instanceof ClaudeError
        )
          return { ok: false, error: error.message };
        console.error("AI rewrite failed:", error);
        return { ok: false, error: "That did not work. No credits were used." };
      }
    },
  );
