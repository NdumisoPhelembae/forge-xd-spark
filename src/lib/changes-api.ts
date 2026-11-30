// Server functions for the Changes tab in /app: what changed on the site's
// top pages, and the clicks before and after each change.
import { createServerFn } from "@tanstack/react-start";
import type { ChangesState } from "./server/page-watch.server";

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

export const getChangesState = createServerFn({ method: "GET" }).handler(
  async (): Promise<ChangesState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { changesState } = await import("./server/page-watch.server");
    const { activeSiteId } = await import("./server/sites.server");
    return changesState(user.id, user.plan, await activeSiteId(user.id));
  },
);
