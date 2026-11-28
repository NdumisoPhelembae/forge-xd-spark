// Server function the /app page uses to find the signed in user.
import { createServerFn } from "@tanstack/react-start";
import type { AppUser } from "./server/accounts.server";

export type AppSession =
  { status: "signed-in"; user: AppUser } | { status: "signed-out" } | { status: "unavailable" };

export const getAppSession = createServerFn({ method: "GET" }).handler(
  async (): Promise<AppSession> => {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { isDatabaseConfigured } = await import("./server/db.server");
    const { googleConfigured } = await import("./server/google-auth.server");
    if (!isDatabaseConfigured() || !googleConfigured()) return { status: "unavailable" };
    const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
    try {
      const user = await userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
      return user ? { status: "signed-in", user } : { status: "signed-out" };
    } catch (error) {
      console.error("Session lookup failed:", error);
      return { status: "unavailable" };
    }
  },
);
