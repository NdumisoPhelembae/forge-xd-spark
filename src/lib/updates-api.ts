// Server functions for the Google updates tab.
import { createServerFn } from "@tanstack/react-start";
import type { UpdatesTabState } from "./server/updates-tab.server";

export type UpdatesResult = { ok: true } | { ok: false; error: string };

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

export const getUpdatesTab = createServerFn({ method: "GET" }).handler(
  async (): Promise<UpdatesTabState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { updatesTabFor } = await import("./server/updates-tab.server");
    return updatesTabFor(user).catch((error) => {
      console.error("Google updates tab failed:", error);
      return null;
    });
  },
);

/** Google ranking update start dates (16 months), for the markers on clicks charts. */
export const getUpdateDates = createServerFn({ method: "GET" }).handler(
  async (): Promise<Array<{ title: string; begin: string }>> => {
    const user = await signedInUser();
    if (!user) return [];
    const { recentUpdates } = await import("./server/google-updates.server");
    return (await recentUpdates().catch(() => [])).map((u) => ({ title: u.title, begin: u.begin }));
  },
);

async function run(task: () => Promise<void>): Promise<UpdatesResult> {
  const { UpdatesTabError } = await import("./server/updates-tab.server");
  try {
    await task();
    return { ok: true };
  } catch (error) {
    if (error instanceof UpdatesTabError) return { ok: false, error: error.message };
    if (error instanceof Error && error.name === "ReadOnlyError")
      return { ok: false, error: error.message };
    console.error("Saving the note failed:", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

export const saveNote = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => (data ?? {}) as Record<string, unknown>)
  .handler(async ({ data }): Promise<UpdatesResult> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { addNote } = await import("./server/updates-tab.server");
    return run(() => addNote(user, data));
  });

export const removeNote = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => ({ id: Number((data as { id?: unknown } | null)?.id) }))
  .handler(async ({ data }): Promise<UpdatesResult> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const { deleteNote } = await import("./server/updates-tab.server");
    return run(() => deleteNote(user, data.id));
  });
