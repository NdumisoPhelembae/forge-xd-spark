// Server function for the AI search picture on the GEO tab.
import { createServerFn } from "@tanstack/react-start";
import type { AiPicture } from "./server/ai-picture.server";

export const getAiPicture = createServerFn({ method: "GET" }).handler(
  async (): Promise<AiPicture | null> => {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
    const user = await userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
    if (!user) return null;
    const { aiPicture } = await import("./server/ai-picture.server");
    try {
      return await aiPicture(user);
    } catch (error) {
      console.error("AI search picture failed:", error);
      return null;
    }
  },
);
