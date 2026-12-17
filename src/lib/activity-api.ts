// The app tells the server it was opened, or which tab was opened, for the
// owner's admin (17 December 2026). See src/lib/activity.ts for what is kept.
import { createServerFn } from "@tanstack/react-start";

export const trackActivity = createServerFn({ method: "POST" })
  .inputValidator((d: { tab?: string | null; w?: number; tz?: string; lang?: string }) => ({
    tab: typeof d?.tab === "string" ? d.tab.slice(0, 20) : null,
    w: Number(d?.w) || 0,
    tz: typeof d?.tz === "string" ? d.tz.slice(0, 50) : "",
    lang: typeof d?.lang === "string" ? d.lang.slice(0, 20) : "",
  }))
  .handler(async ({ data }): Promise<void> => {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
    const user = await userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
    if (!user) return;
    const { recordVisit } = await import("./server/activity.server");
    await recordVisit({
      personId: user.personId,
      accountId: user.id,
      tab: data.tab,
      userAgent: getRequestHeader("user-agent") ?? "",
      width: data.w,
      timeZone: data.tz,
      language: data.lang,
    });
  });
