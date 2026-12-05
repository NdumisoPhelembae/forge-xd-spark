// Server functions for the Social listening section.
import { createServerFn } from "@tanstack/react-start";
import type { ListeningState } from "./server/listening.server";

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

type Result = { ok: true } | { ok: false; error: string };

async function guard(run: () => Promise<unknown>): Promise<Result> {
  const mod = await import("./server/listening.server");
  const { GapError } = await import("./server/gaps.server");
  try {
    await run();
    return { ok: true };
  } catch (error) {
    if (error instanceof mod.ListeningError || error instanceof GapError)
      return { ok: false, error: error.message };
    if (error instanceof Error && error.name === "ReadOnlyError")
      return { ok: false, error: error.message };
    console.error("Social listening request failed:", error);
    return { ok: false, error: "That did not work. Please try again." };
  }
}

export const getListening = createServerFn({ method: "GET" }).handler(
  async (): Promise<ListeningState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { listeningState } = await import("./server/listening.server");
    try {
      return await listeningState(user);
    } catch (error) {
      console.error("Social listening state failed:", error);
      return null;
    }
  },
);

export const saveListening = createServerFn({ method: "POST" })
  .inputValidator((d: { topics: string[]; profiles: Record<string, Record<string, string>> }) => d)
  .handler(async ({ data }): Promise<Result> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const mod = await import("./server/listening.server");
    return guard(() => mod.saveSettings(user, data));
  });

export const logListeningReview = createServerFn({ method: "POST" })
  .inputValidator((d: { id: number }) => d)
  .handler(async ({ data }): Promise<Result> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const mod = await import("./server/listening.server");
    return guard(() => mod.logReview(user, Number(data.id)));
  });

export const setListeningOn = createServerFn({ method: "POST" })
  .inputValidator((d: { on: boolean }) => d)
  .handler(async ({ data }): Promise<Result> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const mod = await import("./server/listening.server");
    return guard(() => mod.setListening(user, Boolean(data.on)));
  });
