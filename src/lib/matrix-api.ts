// Server functions for the Competitor Keyword Matrix in /app.
import { createServerFn } from "@tanstack/react-start";
import type { MatrixState } from "./server/matrix.server";
import type { PlanId } from "./plans";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

async function run<T extends object>(
  task: (
    user: { id: number; plan: PlanId },
    mod: typeof import("./server/matrix.server"),
  ) => Promise<T>,
): Promise<Result<T>> {
  const user = await signedInUser();
  if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
  const mod = await import("./server/matrix.server");
  const { DfsError } = await import("./server/dataforseo.server");
  try {
    return { ok: true, ...(await task(user, mod)) };
  } catch (error) {
    if (error instanceof mod.MatrixError || error instanceof DfsError)
      return { ok: false, error: error.message };
    if (error instanceof Error && error.name === "ReadOnlyError")
      return { ok: false, error: error.message };
    console.error("Competitor matrix failed:", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const obj = (d: unknown) => (d ?? {}) as Record<string, unknown>;
const int = (v: unknown) => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

export const getMatrixState = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => ({
    months: int(obj(d)["months"]) || 3,
    country: int(obj(d)["country"]) || null,
  }))
  .handler(async ({ data }): Promise<MatrixState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const mod = await import("./server/matrix.server");
    const state = await mod.matrixState(user, data.months, data.country);
    // Only a ForgeXD admin is sent the date of the last Google check.
    const { isAdmin } = await import("./server/admin.server");
    if (!isAdmin(user.email) || !state.rows.length) return state;
    const { lastCheckOf } = await import("./last-check");
    return { ...state, lastCheck: lastCheckOf(state.rows.map((r) => r.checkedOn)) };
  });

export const saveMatrixSettings = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({
    location: obj(d)["location"],
    device: obj(d)["device"],
    competitors: obj(d)["competitors"],
    extraLocations: obj(d)["extraLocations"],
  }))
  .handler(async ({ data }): Promise<Result> =>
    run(async (user, mod) => {
      await mod.saveSettings(user, data);
      return {};
    }),
  );

export const addMatrixKeywords = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => {
    const k = obj(d)["keywords"];
    return { keywords: Array.isArray(k) ? k.slice(0, 200).map((x) => String(x ?? "")) : [] };
  })
  .handler(async ({ data }): Promise<Result<{ added: number; queued: number }>> =>
    run((user, mod) => mod.addKeywords(user, data.keywords)),
  );

export const setMatrixIntent = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({ id: int(obj(d)["id"]), intent: obj(d)["intent"] }))
  .handler(async ({ data }): Promise<Result> =>
    run(async (user, mod) => {
      await mod.setIntent(user, data.id, data.intent);
      return {};
    }),
  );

export const removeMatrixKeyword = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({ id: int(obj(d)["id"]) }))
  .handler(async ({ data }): Promise<Result> =>
    run(async (user, mod) => {
      await mod.removeKeyword(user, data.id);
      return {};
    }),
  );

export const refreshMatrixKeyword = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({ id: int(obj(d)["id"]) }))
  .handler(async ({ data }): Promise<Result> =>
    run(async (user, mod) => {
      await mod.refreshKeyword(user, data.id);
      return {};
    }),
  );

export const suggestMatrixCompetitors = createServerFn({ method: "POST" }).handler(
  async (): Promise<
    Result<{ found: Array<{ domain: string; shared: number; avgPosition: number | null }> }>
  > => run(async (user, mod) => ({ found: await mod.suggestCompetitors(user) })),
);

export const getKeywordHistory = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({
    id: int(obj(d)["id"]),
    country: int(obj(d)["country"]) || null,
  }))
  .handler(
    async ({
      data,
    }): Promise<
      Result<{
        history: Array<{
          on: string;
          you: number | null;
          competitors: Array<{ domain: string; rank: number | null }>;
          gap: string;
        }>;
      }>
    > =>
      run(async (user, mod) => ({
        history: await mod.keywordHistory(user, data.id, data.country),
      })),
  );

export const getKeywordSerp = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({
    id: int(obj(d)["id"]),
    country: int(obj(d)["country"]) || null,
  }))
  .handler(async ({ data }) =>
    run(async (user, mod) => ({ serp: await mod.keywordSerp(user, data.id, data.country) })),
  );

export const getIdeas = createServerFn({ method: "POST" }).handler(async () =>
  run(async (user, mod) => ({ state: await mod.ideasState(user) })),
);

export const refreshIdeasFn = createServerFn({ method: "POST" }).handler(async () =>
  run(async (user, mod) => ({ state: await mod.refreshIdeas(user) })),
);

export const getTopSpots = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => {
    const k = obj(d)["keywords"];
    return { keywords: Array.isArray(k) ? k.slice(0, 300).map((x) => String(x ?? "")) : [] };
  })
  .handler(async ({ data }): Promise<import("./server/top-spots.server").TopSpots | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { topSpots } = await import("./server/top-spots.server");
    return topSpots(user, data.keywords).catch((error) => {
      console.error("Top spots failed:", error);
      return null;
    });
  });
