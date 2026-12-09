// Sales by channel (9 December 2026): where a business's leads and revenue come
// from, month by month over a year, so search can be judged against ads in the
// owner's own numbers. Google Analytics groups visits by channel; AI assistants
// are split out by their source, and search is split by engine. Pure.
import { assistantFor } from "./ai-referrals";

export type ChannelKey =
  | "google"
  | "bing"
  | "other_search"
  | "ai"
  | "paid"
  | "direct"
  | "referral"
  | "social"
  | "email"
  | "other";

export const CHANNELS: Array<{ key: ChannelKey; label: string; search?: boolean }> = [
  { key: "google", label: "Google search", search: true },
  { key: "bing", label: "Bing search", search: true },
  { key: "other_search", label: "Other search engines", search: true },
  { key: "ai", label: "AI assistants" },
  { key: "paid", label: "Paid ads" },
  { key: "direct", label: "Direct" },
  { key: "referral", label: "Other websites" },
  { key: "social", label: "Social" },
  { key: "email", label: "Email" },
  { key: "other", label: "Other" },
];

export const SEARCH_KEYS: ChannelKey[] = ["google", "bing", "other_search"];

/** One visit source into a channel. AI assistants are recognised by source first. */
export function channelOf(group: string, source: string): ChannelKey {
  if (assistantFor(source)) return "ai";
  const g = group.trim().toLowerCase();
  const src = source.trim().toLowerCase();
  if (g === "organic search") {
    if (/(^|\.)google\./.test(src) || src === "google") return "google";
    if (/(^|\.)bing\./.test(src) || src === "bing") return "bing";
    return "other_search";
  }
  if (/^paid|cross-network|display|^affiliates?$/.test(g)) return "paid";
  if (g === "direct") return "direct";
  if (g === "referral") return "referral";
  if (g.includes("social") || g === "organic video") return "social";
  if (g === "email") return "email";
  return "other";
}

export type ChannelRow = {
  month: string; // "2026-11"
  group: string;
  source: string;
  sessions: number;
  /** Visits with at least one key event: a lead or sale, counted once a visit. */
  leads: number;
  revenue: number;
};

export type ChannelTotals = { sessions: number; leads: number; revenue: number };

export type ChannelReport = {
  months: string[];
  byChannel: Array<{ key: ChannelKey; months: ChannelTotals[]; total: ChannelTotals }>;
  /** Google Ads spend by month, when Ads is linked to Analytics. */
  adCost: number[] | null;
};

const zero = (): ChannelTotals => ({ sessions: 0, leads: 0, revenue: 0 });

/** Rows from Analytics into channels by month, oldest month first. */
export function buildChannelReport(
  rows: ChannelRow[],
  months: string[],
  adCostByMonth?: Record<string, number> | null,
): ChannelReport {
  const index = new Map(months.map((m, i) => [m, i]));
  const by = new Map<ChannelKey, ChannelTotals[]>();
  for (const r of rows) {
    const i = index.get(r.month);
    if (i === undefined) continue;
    const key = channelOf(r.group, r.source);
    const list = by.get(key) ?? months.map(zero);
    list[i]!.sessions += r.sessions;
    list[i]!.leads += r.leads;
    list[i]!.revenue += r.revenue;
    by.set(key, list);
  }
  const byChannel = CHANNELS.filter((c) => by.has(c.key)).map((c) => {
    const list = by.get(c.key)!;
    return {
      key: c.key,
      months: list,
      total: list.reduce(
        (t, m) => ({
          sessions: t.sessions + m.sessions,
          leads: t.leads + m.leads,
          revenue: t.revenue + m.revenue,
        }),
        zero(),
      ),
    };
  });
  const cost = adCostByMonth ? months.map((m) => adCostByMonth[m] ?? 0) : null;
  return { months, byChannel, adCost: cost && cost.some((c) => c > 0) ? cost : null };
}

/** The last `n` full calendar months before `today`, oldest first, as "YYYY-MM". */
export function fullMonths(today: string, n = 12): string[] {
  const [y, m] = today.split("-").map(Number) as [number, number];
  return Array.from({ length: n }, (_, i) =>
    new Date(Date.UTC(y, m - 1 - n + i, 1)).toISOString().slice(0, 7),
  );
}

export type Share = { key: ChannelKey; value: number; share: number };

/** Each channel's share of leads (or revenue), largest first; empty when there is nothing. */
export function shares(report: ChannelReport, by: "leads" | "revenue", lastMonths = 12): Share[] {
  const from = Math.max(0, report.months.length - lastMonths);
  const list = report.byChannel.map((c) => ({
    key: c.key,
    value: c.months.slice(from).reduce((n, m) => n + m[by], 0),
  }));
  const total = list.reduce((n, c) => n + c.value, 0);
  if (!total) return [];
  return list
    .filter((c) => c.value > 0)
    .map((c) => ({ ...c, share: c.value / total }))
    .sort((a, b) => b.value - a.value);
}

export type Money = {
  /** What the site's search clicks would cost as Google Ads clicks, a month. */
  adEquivalent: number | null;
  /** Leads a month from search (all engines) and from paid ads, over the last 3 months. */
  searchLeads: number;
  paidLeads: number;
  /** Cost of one lead, when the spend is known. */
  searchCostPerLead: number | null;
  paidCostPerLead: number | null;
  /** Leads a month in dollars, when the owner gave a lead value or the site tracks revenue. */
  searchValue: number | null;
};

/**
 * Search against ads in money, over the last three full months: leads a month
 * from each, the cost of one lead when the spend is known, and what the
 * search clicks would cost to buy as ads.
 */
export function money(
  report: ChannelReport,
  opts: { seoSpend: number | null; leadValue: number | null; adEquivalent: number | null },
): Money {
  const last = (key: ChannelKey | ChannelKey[], field: keyof ChannelTotals) => {
    const keys = Array.isArray(key) ? key : [key];
    const from = Math.max(0, report.months.length - 3);
    const span = report.months.length - from || 1;
    return (
      report.byChannel
        .filter((c) => keys.includes(c.key))
        .reduce((n, c) => n + c.months.slice(from).reduce((s, m) => s + m[field], 0), 0) / span
    );
  };
  const searchLeads = last(SEARCH_KEYS, "leads");
  const paidLeads = last("paid", "leads");
  const searchRevenue = last(SEARCH_KEYS, "revenue");
  const adCost = report.adCost
    ? report.adCost.slice(-3).reduce((n, c) => n + c, 0) / Math.min(3, report.adCost.length)
    : null;
  return {
    adEquivalent: opts.adEquivalent,
    searchLeads,
    paidLeads,
    searchCostPerLead: opts.seoSpend && searchLeads ? opts.seoSpend / searchLeads : null,
    paidCostPerLead: adCost && paidLeads ? adCost / paidLeads : null,
    searchValue:
      searchRevenue > 0
        ? searchRevenue
        : opts.leadValue && searchLeads
          ? searchLeads * opts.leadValue
          : null,
  };
}

/** One sentence for the monthly email: search's share of last month's leads. */
export function lastMonthLine(report: ChannelReport): string | null {
  const i = report.months.length - 1;
  if (i < 0) return null;
  const leads = (keys: ChannelKey[]) =>
    report.byChannel
      .filter((c) => keys.includes(c.key))
      .reduce((n, c) => n + c.months[i]!.leads, 0);
  const all = report.byChannel.reduce((n, c) => n + c.months[i]!.leads, 0);
  if (!all) return null;
  const search = leads(SEARCH_KEYS);
  const ai = leads(["ai"]);
  const month = new Date(`${report.months[i]}-01T00:00:00Z`).toLocaleDateString("en-GB", {
    month: "long",
    timeZone: "UTC",
  });
  return `In ${month}, search brought ${Math.round((search / all) * 100)}% of your leads (${search} of ${all})${
    ai ? `, and AI assistants ${ai}` : ""
  }.`;
}
