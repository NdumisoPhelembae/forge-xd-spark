// Server function for the Backlinks tab.
import { createServerFn } from "@tanstack/react-start";
import type { BacklinksState } from "./server/backlinks.server";

export const getBacklinks = createServerFn({ method: "GET" }).handler(
  async (): Promise<BacklinksState | null> => {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
    const user = await userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
    if (!user) return null;
    const { backlinksState } = await import("./server/backlinks.server");
    try {
      return await backlinksState(user);
    } catch (error) {
      console.error("Backlinks state failed:", error);
      return null;
    }
  },
);
