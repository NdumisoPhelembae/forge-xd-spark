// Server functions for sharing reports: a private link with views counted, and email.
import { createServerFn } from "@tanstack/react-start";
import type { ShareRow, SharedReport } from "./server/report-share.server";

type Fail = { ok: false; error: string };
const obj = (d: unknown) => (d ?? {}) as Record<string, unknown>;

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

async function run<T extends object>(
  task: (user: NonNullable<Awaited<ReturnType<typeof signedInUser>>>) => Promise<T>,
): Promise<({ ok: true } & T) | Fail> {
  const user = await signedInUser();
  if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
  const { ShareError } = await import("./server/report-share.server");
  try {
    return { ok: true, ...(await task(user)) };
  } catch (error) {
    if (error instanceof ShareError) return { ok: false, error: error.message };
    if (error instanceof Error && error.name === "ReadOnlyError")
      return { ok: false, error: error.message };
    console.error("Report sharing failed:", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

export const shareReport = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => {
    const m = String(obj(d)["month"] ?? "");
    const span = Number(obj(d)["span"]);
    return {
      month: /^\d{4}-\d{2}$/.test(m) ? m : null,
      span: ([1, 3, 6, 12] as const).find((x) => x === span) ?? 1,
    };
  })
  .handler(async ({ data }) =>
    run(async (user) => {
      const { createShare } = await import("./server/report-share.server");
      return { share: await createShare(user, data.month, data.span) };
    }),
  );

export const listReportShares = createServerFn({ method: "GET" }).handler(
  async (): Promise<ShareRow[]> => {
    const user = await signedInUser();
    if (!user) return [];
    const { listShares } = await import("./server/report-share.server");
    return listShares(user).catch(() => []);
  },
);

export const stopReportShare = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({ id: Number(obj(d)["id"]) || 0 }))
  .handler(async ({ data }) =>
    run(async (user) => {
      const { revokeShare } = await import("./server/report-share.server");
      await revokeShare(user, data.id);
      return {};
    }),
  );

export const emailReportShare = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({
    id: Number(obj(d)["id"]) || 0,
    to: String(obj(d)["to"] ?? "").slice(0, 1000),
    note: String(obj(d)["note"] ?? "").slice(0, 600),
  }))
  .handler(async ({ data }) =>
    run(async (user) => {
      const { emailShare } = await import("./server/report-share.server");
      return { sent: await emailShare(user, data.id, data.to, data.note) };
    }),
  );

/** Public: the shared report behind a link. Views by its owner are not counted. */
export const getSharedReport = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => ({ token: String(obj(d)["token"] ?? "").slice(0, 64) }))
  .handler(async ({ data }): Promise<SharedReport | { paused: true } | null> => {
    const viewer = await signedInUser().catch(() => null);
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    // Link previews (WhatsApp, Slack, email scanners) fetch the page too: those are not views.
    const agent = getRequestHeader("user-agent") ?? "";
    const bot =
      !agent ||
      /bot|crawl|spider|preview|facebookexternalhit|whatsapp|slack|telegram|discord|skype|linkedin|headless|curl|wget|python|go-http/i.test(
        agent,
      );
    const { viewShare } = await import("./server/report-share.server");
    return viewShare(data.token, viewer?.id ?? null, bot).catch(() => null);
  });
