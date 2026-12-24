// Server functions for the owner's admin. Every call checks the signed in
// person is an admin; anyone else gets nothing.
import { createServerFn } from "@tanstack/react-start";
import type {
  AdminOverview,
  AdminSort,
  AdminUserDetail,
  AdminUserRow,
} from "./server/admin.server";
import type { AppAnalytics } from "./server/app-analytics.server";
import type { PlatformUsage } from "./server/platform-usage.server";
import type { FeedbackList } from "./server/feedback.server";
import { FEEDBACK_KINDS, FEEDBACK_STATUSES, FEEDBACK_TOOLS, type FeedbackStatus } from "./feedback";

async function admin() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  const user = await userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
  const { isAdmin } = await import("./server/admin.server");
  return user && isAdmin(user.email) ? user : null;
}

export const getAdminOverview = createServerFn({ method: "GET" }).handler(
  async (): Promise<AdminOverview | null> => {
    if (!(await admin())) return null;
    const { adminOverview } = await import("./server/admin.server");
    return adminOverview();
  },
);

export const getAdminUsers = createServerFn({ method: "POST" })
  .inputValidator(
    (d: { search?: string; plan?: string; sort?: AdminSort; page?: number; gsc?: string }) => ({
      gsc: (["yes", "no"] as const).find((g) => g === d?.gsc) ?? ("" as const),
      search: String(d?.search ?? "").slice(0, 200),
      plan: String(d?.plan ?? "").slice(0, 20),
      sort: (["newest", "active", "cost"] as const).find((s) => s === d?.sort) ?? "newest",
      page: Math.max(0, Math.min(10_000, Number(d?.page) || 0)),
    }),
  )
  .handler(
    async ({
      data,
    }): Promise<{ users: AdminUserRow[]; total: number; pageSize: number } | null> => {
      if (!(await admin())) return null;
      const { adminUsers } = await import("./server/admin.server");
      return adminUsers(data);
    },
  );

export const getAdminUser = createServerFn({ method: "POST" })
  .inputValidator((d: { id: number }) => ({ id: Number(d?.id) }))
  .handler(async ({ data }): Promise<AdminUserDetail | null> => {
    if (!(await admin()) || !Number.isFinite(data.id)) return null;
    const { adminUser } = await import("./server/admin.server");
    return adminUser(data.id);
  });

export const removeAdminUser = createServerFn({ method: "POST" })
  .inputValidator((d: { id: number; confirmEmail: string }) => ({
    id: Number(d?.id),
    confirmEmail: String(d?.confirmEmail ?? "").slice(0, 320),
  }))
  .handler(async ({ data }): Promise<{ ok: true } | { ok: false; error: string }> => {
    const me = await admin();
    if (!me) return { ok: false, error: "Only an admin can do this." };
    const { removeUser, AdminError } = await import("./server/admin.server");
    try {
      await removeUser(me.email, data.id, data.confirmEmail);
      return { ok: true };
    } catch (error) {
      if (error instanceof AdminError) return { ok: false, error: error.message };
      console.error("Removing an account failed:", error);
      return { ok: false, error: "The account could not be removed. Nothing was changed." };
    }
  });

/** Whether the signed in person can open the admin (for the account menu link). */
export const getAdminAccess = createServerFn({ method: "GET" }).handler(
  async (): Promise<boolean> => Boolean(await admin()),
);

/** Usage counts from the SEO Audit phone app, for the admin's app tab. */
export const getAdminAppAnalytics = createServerFn({ method: "POST" })
  .inputValidator((d: { days?: number }) => ({
    days: ([7, 30, 90, 365] as const).find((p) => p === Number(d?.days)) ?? 30,
  }))
  .handler(async ({ data }): Promise<AppAnalytics | null> => {
    if (!(await admin())) return null;
    const { appAnalytics } = await import("./server/app-analytics.server");
    return appAnalytics(data.days);
  });

/** How accounts use SEO Intelligence, for the admin's Usage view. */
export const getAdminUsage = createServerFn({ method: "POST" })
  .inputValidator((d: { days?: number }) => ({
    days: ([7, 30, 90, 365] as const).find((p) => p === Number(d?.days)) ?? 30,
  }))
  .handler(async ({ data }): Promise<PlatformUsage | null> => {
    if (!(await admin())) return null;
    const { platformUsage } = await import("./server/platform-usage.server");
    return platformUsage(data.days);
  });

/** Feedback and suggestions people sent, for the admin's Feedback tab. */
export const getAdminFeedback = createServerFn({ method: "POST" })
  .inputValidator((d: { status?: string; kind?: string; tool?: string }) => ({
    status: (["open", "done", "all"] as const).find((s) => s === d?.status) ?? "open",
    kind: FEEDBACK_KINDS.find((k) => k === d?.kind) ?? ("" as const),
    tool: FEEDBACK_TOOLS.find((t) => t === d?.tool) ?? ("" as const),
  }))
  .handler(async ({ data }): Promise<FeedbackList | null> => {
    if (!(await admin())) return null;
    const { listFeedback } = await import("./server/feedback.server");
    return listFeedback(data);
  });

/** Mark an entry new, read or done. */
export const setAdminFeedbackStatus = createServerFn({ method: "POST" })
  .inputValidator((d: { id: number; status: string }) => ({
    id: Number(d?.id),
    status: FEEDBACK_STATUSES.find((s) => s === d?.status) ?? null,
  }))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    if (!(await admin()) || !Number.isFinite(data.id) || !data.status) return { ok: false };
    const { setFeedbackStatus } = await import("./server/feedback.server");
    await setFeedbackStatus(data.id, data.status as FeedbackStatus);
    return { ok: true };
  });

/** Delete an entry for good, such as spam or a person asking to be removed. */
export const deleteAdminFeedback = createServerFn({ method: "POST" })
  .inputValidator((d: { id: number }) => ({ id: Number(d?.id) }))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    if (!(await admin()) || !Number.isFinite(data.id)) return { ok: false };
    const { deleteFeedback } = await import("./server/feedback.server");
    await deleteFeedback(data.id);
    return { ok: true };
  });

/** How close each Visibility Gap lens came to what CTR tests gained (totals only). */
export const getMethodCheck = createServerFn({ method: "GET" }).handler(
  async (): Promise<import("./server/method-check.server").MethodCheck | null> => {
    if (!(await admin())) return null;
    const { methodCheck } = await import("./server/method-check.server");
    return methodCheck();
  },
);
