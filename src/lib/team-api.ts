// Server functions for team and client seats in /app.
import { createServerFn } from "@tanstack/react-start";
import type { TeamState } from "./server/team.server";

type Result = { ok: true } | { ok: false; error: string };

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

async function run(
  task: (user: NonNullable<Awaited<ReturnType<typeof signedInUser>>>) => Promise<void>,
): Promise<Result> {
  const user = await signedInUser();
  if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
  const { TeamError } = await import("./server/team.server");
  try {
    await task(user);
    return { ok: true };
  } catch (error) {
    if (error instanceof TeamError) return { ok: false, error: error.message };
    if (error instanceof Error && error.name === "ReadOnlyError")
      return { ok: false, error: error.message };
    console.error("Team change failed:", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const obj = (d: unknown) => (d ?? {}) as Record<string, unknown>;
const int = (v: unknown) => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

export const getTeamState = createServerFn({ method: "GET" }).handler(
  async (): Promise<TeamState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { teamState } = await import("./server/team.server");
    return teamState(user);
  },
);

export const inviteMember = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({
    email: obj(d)["email"],
    role: obj(d)["role"],
    siteIds: obj(d)["siteIds"],
  }))
  .handler(async ({ data }) =>
    run(async (user) => (await import("./server/team.server")).invite(user, data)),
  );

export const setClientSites = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({ id: int(obj(d)["id"]), siteIds: obj(d)["siteIds"] }))
  .handler(async ({ data }) =>
    run(async (user) =>
      (await import("./server/team.server")).updateClientSites(user, data.id, data.siteIds),
    ),
  );

export const removeMemberFn = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({ id: int(obj(d)["id"]) }))
  .handler(async ({ data }) =>
    run(async (user) => (await import("./server/team.server")).removeMember(user, data.id)),
  );

export const switchWorkspaceFn = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({ ownerId: int(obj(d)["ownerId"]) || null }))
  .handler(async ({ data }) =>
    run(async (user) => (await import("./server/team.server")).switchWorkspace(user, data.ownerId)),
  );
