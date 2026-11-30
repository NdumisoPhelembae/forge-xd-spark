// Server functions for white-label report branding in /app.
import { createServerFn } from "@tanstack/react-start";
import type { Branding } from "./server/branding.server";

export type BrandingState = { available: boolean; canEdit: boolean; branding: Branding | null };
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
  const { BrandingError } = await import("./server/branding.server");
  try {
    await task(user);
    return { ok: true };
  } catch (error) {
    if (error instanceof BrandingError) return { ok: false, error: error.message };
    if (error instanceof Error && error.name === "ReadOnlyError")
      return { ok: false, error: error.message };
    console.error("Branding change failed:", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

export const getBrandingState = createServerFn({ method: "GET" }).handler(
  async (): Promise<BrandingState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const mod = await import("./server/branding.server");
    return {
      available: mod.brandingAvailable(user.plan),
      canEdit: user.role === "owner" && mod.brandingAvailable(user.plan),
      branding: await mod.brandingFor(user.id, user.plan),
    };
  },
);

export const saveBrandingFn = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({
    branding: (d as Record<string, unknown> | null)?.["branding"] ?? null,
  }))
  .handler(async ({ data }) =>
    run(async (user) =>
      (await import("./server/branding.server")).saveBranding(user, data.branding),
    ),
  );

export const clearBrandingFn = createServerFn({ method: "POST" }).handler(async () =>
  run(async (user) => (await import("./server/branding.server")).clearBranding(user)),
);
