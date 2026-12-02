// Server functions for the Progress tab: timeline, goal and brand searches.
import { createServerFn } from "@tanstack/react-start";
import type { ProgressState } from "./server/progress.server";

export type ProgressResult = { ok: true } | { ok: false; error: string };

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

export const getProgress = createServerFn({ method: "GET" }).handler(
  async (): Promise<ProgressState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { progressFor } = await import("./server/progress.server");
    return progressFor(user).catch((error) => {
      console.error("Progress failed:", error);
      return null;
    });
  },
);

async function run(task: () => Promise<void>): Promise<ProgressResult> {
  const { ProgressError } = await import("./server/progress.server");
  try {
    await task();
    return { ok: true };
  } catch (error) {
    if (error instanceof ProgressError) return { ok: false, error: error.message };
    if (error instanceof Error && error.name === "ReadOnlyError")
      return { ok: false, error: error.message };
    console.error("Saving the goal failed:", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

export const saveGoal = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => (data ?? {}) as Record<string, unknown>)
  .handler(async ({ data }): Promise<ProgressResult> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { setGoal } = await import("./server/progress.server");
    return run(() => setGoal(user, data));
  });

export const removeGoal = createServerFn({ method: "POST" }).handler(
  async (): Promise<ProgressResult> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { clearGoal } = await import("./server/progress.server");
    return run(() => clearGoal(user));
  },
);
