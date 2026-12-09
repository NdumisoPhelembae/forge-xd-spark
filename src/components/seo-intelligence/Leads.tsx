// Clicks as leads anywhere in the dashboard: one fetch of the site's converting
// rates (Google Analytics), then <Leads page clicks /> prints "about N leads".
// Shows nothing when Analytics is not connected or its key events are not leads.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { getLeadRates } from "../../lib/leads-api";
import { formatLeads, leadsAt, type LeadRates } from "../../lib/missed-leads";

const Ctx = createContext<LeadRates | null>(null);

export function LeadRatesProvider({ children }: { children: ReactNode }) {
  const [rates, setRates] = useState<LeadRates | null>(null);
  useEffect(() => {
    let live = true;
    getLeadRates()
      .then((r) => {
        if (live) setRates(r);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return <Ctx.Provider value={rates}>{children}</Ctx.Provider>;
}

/** Fixed rates, for a shared report frozen with the rates of its day. */
export function LeadRatesStatic({
  rates,
  children,
}: {
  rates: LeadRates | null;
  children: ReactNode;
}) {
  return <Ctx.Provider value={rates}>{children}</Ctx.Provider>;
}

export function useLeadRates(): LeadRates | null {
  return useContext(Ctx);
}

/** "about 3 leads" for a click count on a page; signed when `change` is set. */
export function Leads({
  page,
  clicks,
  change = false,
  className = "block text-sm text-muted-foreground",
}: {
  page: string | null;
  clicks: number;
  change?: boolean;
  className?: string;
}) {
  const rates = useLeadRates();
  if (!rates || !clicks) return null;
  const n = leadsAt(rates, page, Math.abs(clicks));
  if (n <= 0) return null;
  const sign = change ? (clicks < 0 ? "−" : "+") : "";
  return (
    <span
      className={className}
      title="At this page's share of Google visits that convert, from Google Analytics"
    >
      {sign}
      {formatLeads(n)} lead{n === 1 ? "" : "s"}
    </span>
  );
}
