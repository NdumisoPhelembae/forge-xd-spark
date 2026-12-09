// Server functions for page checks.
import { createServerFn } from "@tanstack/react-start";
import type { ClaimResult, PageCheck } from "./server/page-checks.server";

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

export const claimFreeAudit = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => (data ?? {}) as Record<string, unknown>)
  .handler(async ({ data }): Promise<ClaimResult> => {
    const user = await signedInUser();
    if (!user) return { saved: false, reason: "invalid" };
    // Only the account owner adds sites; others only see what is shared.
    if (user.role && user.role !== "owner") return { saved: false, reason: "other_site" };
    const { claimFreeAudit: claim } = await import("./server/page-checks.server");
    return claim(user, data).catch((error) => {
      console.error("Claiming a free audit failed:", error);
      return { saved: false as const, reason: "invalid" as const };
    });
  });

export const getPageChecks = createServerFn({ method: "GET" }).handler(
  async (): Promise<PageCheck[]> => {
    const user = await signedInUser();
    if (!user) return [];
    const { pageChecksFor } = await import("./server/page-checks.server");
    return pageChecksFor(user).catch(() => []);
  },
);
