// Server function for the AI visibility gap tab (under AI search).
import { createServerFn } from "@tanstack/react-start";
import type { AiGap } from "./server/ai-gap.server";

export const getAiGap = createServerFn({ method: "GET" }).handler(
  async (): Promise<AiGap | null> => {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
    const user = await userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
    if (!user || user.plan === "free") return null;
    const { aiGap } = await import("./server/ai-gap.server");
    try {
      return await aiGap(user);
    } catch (error) {
      console.error("AI visibility gap failed:", error);
      return null;
    }
  },
);
