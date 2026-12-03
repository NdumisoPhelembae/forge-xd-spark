// Server functions for This week on Overview.
import { createServerFn } from "@tanstack/react-start";
import type { ThisWeek } from "./server/actions.server";

export type ActionResult = { ok: true } | { ok: false; error: string };

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

export const getThisWeek = createServerFn({ method: "GET" }).handler(
  async (): Promise<ThisWeek | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { thisWeek } = await import("./server/actions.server");
    return thisWeek(user).catch((error) => {
      console.error("This week failed:", error);
      return null;
    });
  },
);

async function run(task: () => Promise<void>): Promise<ActionResult> {
  const { ActionError } = await import("./server/actions.server");
  try {
    await task();
    return { ok: true };
  } catch (error) {
    if (error instanceof ActionError) return { ok: false, error: error.message };
    if (error instanceof Error && error.name === "ReadOnlyError")
      return { ok: false, error: error.message };
    console.error("Marking the action failed:", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

export const markActionDone = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => ({
    key: String((data as { key?: unknown } | null)?.key ?? ""),
  }))
  .handler(async ({ data }): Promise<ActionResult> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { markDone } = await import("./server/actions.server");
    return run(() => markDone(user, data));
  });

export const undoAction = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => ({ id: Number((data as { id?: unknown } | null)?.id) }))
  .handler(async ({ data }): Promise<ActionResult> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { undoDone } = await import("./server/actions.server");
    return run(() => undoDone(user, data.id));
  });
