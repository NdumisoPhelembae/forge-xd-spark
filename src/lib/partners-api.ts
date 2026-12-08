// Server functions for the Work with ForgeXD tab.
import { createServerFn } from "@tanstack/react-start";
import type { WorkState } from "./server/partners.server";
import type { Application } from "./partners";

async function currentUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

export const getWork = createServerFn({ method: "GET" }).handler(
  async (): Promise<WorkState | null> => {
    const user = await currentUser();
    if (!user || user.role !== "owner") return null;
    const { workState } = await import("./server/partners.server");
    try {
      return await workState(user);
    } catch (error) {
      console.error("Work with ForgeXD state failed:", error);
      return null;
    }
  },
);

export const applyForWork = createServerFn({ method: "POST" })
  .inputValidator((input: Application) => ({
    goal: String(input.goal ?? "").slice(0, 3000),
    budget: String(input.budget ?? "") as Application["budget"],
    timeline: String(input.timeline ?? "") as Application["timeline"],
    interest: String(input.interest ?? "") as Application["interest"],
    notes: String(input.notes ?? "").slice(0, 3000),
  }))
  .handler(async ({ data }): Promise<{ ok: true } | { ok: false; error: string }> => {
    const user = await currentUser();
    if (!user) return { ok: false, error: "Sign in again." };
    const mod = await import("./server/partners.server");
    try {
      await mod.apply(user, data);
      return { ok: true };
    } catch (error) {
      if (error instanceof mod.PartnerError) return { ok: false, error: error.message };
      console.error("Applying failed:", error);
      return {
        ok: false,
        error: "Your application could not be sent. Try again, or email hello@forgexd.studio.",
      };
    }
  });
