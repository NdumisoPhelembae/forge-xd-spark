// Server function for converting rates, so any view can show clicks as leads.
import { createServerFn } from "@tanstack/react-start";
import type { LeadRates } from "./missed-leads";

export const getLeadRates = createServerFn({ method: "GET" }).handler(
  async (): Promise<LeadRates | null> => {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
    const user = await userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
    if (!user) return null;
    const { leadRatesFor } = await import("./server/missed-leads.server");
    return leadRatesFor(user).catch(() => null);
  },
);
