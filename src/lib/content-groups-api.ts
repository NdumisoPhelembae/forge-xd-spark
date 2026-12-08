// Server functions for the Content groups tab.
import { createServerFn } from "@tanstack/react-start";
import type { ContentGroupsState } from "./server/content-groups.server";

async function currentUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

export const getContentGroups = createServerFn({ method: "GET" }).handler(
  async (): Promise<ContentGroupsState | null> => {
    const user = await currentUser();
    if (!user) return null;
    const { contentGroupsState } = await import("./server/content-groups.server");
    try {
      return await contentGroupsState(user);
    } catch (error) {
      console.error("Content groups failed:", error);
      return null;
    }
  },
);

type SaveInput = { id?: number; name: string; patterns: string[] };

export const saveContentGroup = createServerFn({ method: "POST" })
  .inputValidator((input: SaveInput) => ({
    id: typeof input.id === "number" ? input.id : undefined,
    name: String(input.name ?? "").slice(0, 120),
    patterns: Array.isArray(input.patterns)
      ? input.patterns.slice(0, 40).map((p) => String(p).slice(0, 300))
      : [],
  }))
  .handler(async ({ data }): Promise<{ ok: true } | { ok: false; error: string }> => {
    const user = await currentUser();
    if (!user) return { ok: false, error: "Sign in again." };
    if (user.role === "client")
      return { ok: false, error: "Client accounts can view groups but not change them." };
    const mod = await import("./server/content-groups.server");
    try {
      await mod.saveGroup(user, data);
      return { ok: true };
    } catch (error) {
      if (error instanceof mod.GroupsError) return { ok: false, error: error.message };
      console.error("Saving a content group failed:", error);
      return { ok: false, error: "The group could not be saved. Try again." };
    }
  });

export const deleteContentGroup = createServerFn({ method: "POST" })
  .inputValidator((input: { id: number }) => ({ id: Number(input.id) }))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const user = await currentUser();
    if (!user) return { ok: false };
    if (user.role === "client") return { ok: false };
    const { deleteGroup } = await import("./server/content-groups.server");
    await deleteGroup(user, data.id);
    return { ok: true };
  });
