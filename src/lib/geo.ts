// Server functions for the GEO page check in /app.
import { createServerFn } from "@tanstack/react-start";
import type { GeoStart, GeoUsage, StoredGeoCheck } from "./server/geo.server";

async function currentUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

export const getGeoState = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ latest: StoredGeoCheck | null; usage: GeoUsage } | null> => {
    const user = await currentUser();
    if (!user) return null;
    const { geoUsage, latestGeoCheck } = await import("./server/geo.server");
    return { latest: await latestGeoCheck(user.id), usage: await geoUsage(user.id, user.plan) };
  },
);

export const startGeo = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => {
    const url =
      typeof data === "object" && data !== null
        ? String((data as { url?: unknown }).url ?? "")
        : "";
    return { url: url.trim().slice(0, 2048) };
  })
  .handler(async ({ data }): Promise<GeoStart> => {
    const user = await currentUser();
    if (!user) {
      return {
        ok: false,
        error: "Your session ended. Please sign in again.",
        usage: { used: 0, limit: null },
      };
    }
    if (!data.url) {
      const { geoUsage } = await import("./server/geo.server");
      return {
        ok: false,
        error: "Enter the address of a page to check.",
        usage: await geoUsage(user.id, user.plan),
      };
    }
    const { getRequestHeader, getRequestIP } = await import("@tanstack/react-start/server");
    const { deviceFingerprint } = await import("./server/usage.server");
    const { startGeoCheck } = await import("./server/geo.server");
    const fingerprint = deviceFingerprint(
      getRequestIP({ xForwardedFor: true }) ?? "unknown",
      getRequestHeader("user-agent") ?? "",
      getRequestHeader("accept-language") ?? "",
    );
    try {
      return await startGeoCheck(user, data.url, fingerprint);
    } catch (error) {
      const readOnly = error instanceof Error && error.name === "ReadOnlyError";
      if (!readOnly) console.error("GEO check failed:", error);
      const { geoUsage } = await import("./server/geo.server");
      return {
        ok: false,
        error: readOnly
          ? (error as Error).message
          : "Something went wrong running the check. Please try again.",
        usage: await geoUsage(user.id, user.plan),
      };
    }
  });

export const saveGeo = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => {
    const d = (data ?? {}) as Record<string, unknown>;
    return { id: Number(d["id"]), result: d["result"] };
  })
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const user = await currentUser();
    if (!user) return { ok: false };
    const { saveGeoResult } = await import("./server/geo.server");
    return { ok: await saveGeoResult(user, data.id, data.result) };
  });
