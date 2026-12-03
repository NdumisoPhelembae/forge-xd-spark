// Server function for the page profile.
import { createServerFn } from "@tanstack/react-start";
import type { PageProfile } from "./server/page-profile.server";

export type PageProfileResult = { ok: true; profile: PageProfile } | { ok: false; error: string };

export const getPageProfile = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => ({
    url: String((data as { url?: unknown } | null)?.url ?? "").slice(0, 2048),
  }))
  .handler(async ({ data }): Promise<PageProfileResult> => {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
    const user = await userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { pageProfile, PageProfileError } = await import("./server/page-profile.server");
    try {
      return { ok: true, profile: await pageProfile(user, data.url) };
    } catch (error) {
      if (error instanceof PageProfileError) return { ok: false, error: error.message };
      console.error("Page profile failed:", error);
      return { ok: false, error: "Something went wrong. Please try again." };
    }
  });
