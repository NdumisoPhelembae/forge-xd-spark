// Owner only: what paid data and AI cost this month and last, by feature
// (Ndumiso, 7 December 2026), so plan prices can be checked against real spend.
import { createServerFn } from "@tanstack/react-start";

export type SpendView = {
  months: Array<{
    month: string;
    data: Array<{ feature: string; cost: number; accounts: number }>;
    dataTotal: number;
    ai: number;
  }>;
};

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

export const getSpendView = createServerFn({ method: "GET" }).handler(
  async (): Promise<SpendView | null> => {
    const user = await signedInUser();
    const { OWNER_EMAILS } = await import("./server/billing.server");
    if (!user || !OWNER_EMAILS.includes(user.email.trim().toLowerCase())) return null;
    const { spendByFeature } = await import("./server/dataforseo.server");
    const { first } = await import("./server/db.server");
    const now = new Date();
    const months = [0, 1].map((back) => {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
      return d.toISOString().slice(0, 7);
    });
    return {
      months: await Promise.all(
        months.map(async (month) => {
          const data = await spendByFeature(month);
          const ai = await first<{ c: number | null }>(
            "SELECT SUM(cost) AS c FROM claude_spend WHERE DATE_FORMAT(day, '%Y-%m') = ?",
            [month],
          );
          return {
            month,
            data,
            dataTotal: data.reduce((s, r) => s + r.cost, 0),
            ai: Number(ai?.c ?? 0),
          };
        }),
      ),
    };
  },
);
