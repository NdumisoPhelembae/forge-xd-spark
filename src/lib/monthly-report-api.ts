// Server function for the monthly client report.
import { createServerFn } from "@tanstack/react-start";
import type { MonthlyReport } from "./server/monthly-report.server";

export const getMonthlyReport = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => {
    const m = String((data as { month?: unknown } | null)?.month ?? "");
    return { month: /^\d{4}-\d{2}$/.test(m) ? m : null };
  })
  .handler(async ({ data }): Promise<MonthlyReport | null> => {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
    const user = await userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
    if (!user) return null;
    const { monthlyReport } = await import("./server/monthly-report.server");
    try {
      return await monthlyReport(user, data.month);
    } catch (error) {
      console.error("Monthly report failed:", error);
      return null;
    }
  });
