// Server functions for the cluster architecture audit in /app.
import { createServerFn } from "@tanstack/react-start";
import type { ClusterView } from "./server/clusters.server";
import type { PlanId } from "./plans";

export type ClustersState = { available: boolean; siteUrl: string | null; clusters: ClusterView[] };
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

async function run<T extends object>(
  task: (
    user: { id: number; plan: PlanId },
    mod: typeof import("./server/clusters.server"),
  ) => Promise<T>,
): Promise<Result<T>> {
  const user = await signedInUser();
  if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
  const mod = await import("./server/clusters.server");
  try {
    return { ok: true, ...(await task(user, mod)) };
  } catch (error) {
    if (error instanceof mod.ClusterError) return { ok: false, error: error.message };
    if (error instanceof Error && error.name === "ReadOnlyError")
      return { ok: false, error: error.message };
    console.error("Cluster audit failed:", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const obj = (d: unknown) => (d ?? {}) as Record<string, unknown>;
const int = (v: unknown) => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

export const getClustersState = createServerFn({ method: "GET" }).handler(
  async (): Promise<ClustersState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const mod = await import("./server/clusters.server");
    const { activeSiteId } = await import("./server/sites.server");
    const { first } = await import("./server/db.server");
    const id = await activeSiteId(user.id);
    const site = id
      ? await first<{ url: string }>("SELECT url FROM sites WHERE id = ?", [id])
      : null;
    const available = mod.clustersAvailable(user.plan);
    return {
      available,
      siteUrl: site?.url ?? null,
      clusters: available && site ? await mod.listClusters(user) : [],
    };
  },
);

export const saveCluster = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({
    id: int(obj(d)["id"]),
    name: obj(d)["name"],
    destination: obj(d)["destination"],
  }))
  .handler(async ({ data }): Promise<Result> =>
    run(async (user, mod) => {
      if (data.id) await mod.updateCluster(user, data.id, data);
      else await mod.createCluster(user, data);
      return {};
    }),
  );

export const deleteClusterFn = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({ id: int(obj(d)["id"]) }))
  .handler(async ({ data }): Promise<Result> =>
    run(async (user, mod) => {
      await mod.deleteCluster(user, data.id);
      return {};
    }),
  );

export const addClusterPosts = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => {
    const urls = obj(d)["urls"];
    return {
      id: int(obj(d)["id"]),
      urls: Array.isArray(urls) ? urls.slice(0, 20).map((u) => String(u ?? "").slice(0, 2048)) : [],
    };
  })
  .handler(async ({ data }): Promise<Result<{ added: number; skipped: string[] }>> =>
    run((user, mod) => mod.addPosts(user, data.id, data.urls)),
  );

export const setClusterPostType = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({
    id: int(obj(d)["id"]),
    postId: int(obj(d)["postId"]),
    type: obj(d)["type"],
  }))
  .handler(async ({ data }): Promise<Result> =>
    run(async (user, mod) => {
      await mod.setPostType(user, data.id, data.postId, data.type);
      return {};
    }),
  );

export const removeClusterPost = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({ id: int(obj(d)["id"]), postId: int(obj(d)["postId"]) }))
  .handler(async ({ data }): Promise<Result> =>
    run(async (user, mod) => {
      await mod.removePost(user, data.id, data.postId);
      return {};
    }),
  );

export const checkClusterFn = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({ id: int(obj(d)["id"]) }))
  .handler(async ({ data }): Promise<Result> =>
    run(async (user, mod) => {
      await mod.checkCluster(user, data.id);
      return {};
    }),
  );

export const getClusterSuggestions = createServerFn({ method: "POST" }).handler(
  async (): Promise<Result<{ state: import("./server/clusters.server").SuggestState }>> =>
    run(async (user, mod) => ({ state: await mod.suggest(user) })),
);

export const acceptClusterSuggestion = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({
    name: obj(d)["name"],
    destination: obj(d)["destination"],
    posts: obj(d)["posts"],
  }))
  .handler(async ({ data }): Promise<Result> =>
    run(async (user, mod) => {
      await mod.acceptSuggestion(user, data);
      return {};
    }),
  );

export const markNotOffer = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({ url: obj(d)["url"] }))
  .handler(async ({ data }): Promise<Result> =>
    run(async (user, mod) => {
      await mod.markNotOffer(user, data.url);
      return {};
    }),
  );
