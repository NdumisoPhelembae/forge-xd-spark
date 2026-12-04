// Backlinks (Ndumiso, 4 December 2026): the link profile, new and lost links,
// links that land on broken pages with the page to redirect them to, and on
// Pro and above the competitor link gap and links per page. Paid data is Live
// only for backlinks (no queue exists, so Live costs no more), an exception
// Ndumiso approved for backlinks alone. Pure, safe on client and server.
import type { PlanId } from "./plans";

export type BacklinkKind = "summary" | "timeseries" | "new" | "lost" | "pages" | "gap";

/** How often each part refreshes, in days. */
export const REFRESH_DAYS: Record<BacklinkKind, number> = {
  summary: 30,
  timeseries: 7,
  new: 30,
  lost: 30,
  pages: 30,
  gap: 30,
};

export function backlinksAvailable(plan: PlanId): boolean {
  return plan !== "free";
}

/** Competitor gap and links per page come with Pro. */
export function backlinksPro(plan: PlanId): boolean {
  return plan === "pro" || plan === "agency" || plan === "enterprise";
}

export function kindsFor(plan: PlanId): BacklinkKind[] {
  if (!backlinksAvailable(plan)) return [];
  const base: BacklinkKind[] = ["summary", "timeseries", "new", "lost", "pages"];
  return backlinksPro(plan) ? [...base, "gap"] : base;
}

/** Rough cost of one refresh of a part, for the budget check: a task plus its rows. */
export const KIND_ESTIMATE: Record<BacklinkKind, number> = {
  summary: 0.03,
  timeseries: 0.03,
  new: 0.03,
  lost: 0.03,
  pages: 0.07,
  gap: 0.04,
};

export type Summary = {
  backlinks: number;
  referringDomains: number;
  referringDomainsNofollow: number;
  rank: number | null;
  spamScore: number | null;
  brokenBacklinks: number;
  brokenPages: number;
};

export type WeekPoint = {
  date: string;
  newDomains: number;
  lostDomains: number;
  newLinks: number;
  lostLinks: number;
};

export type LinkingDomain = {
  domain: string;
  rank: number | null;
  backlinks: number;
  firstSeen: string | null;
  lostDate: string | null;
  spamScore: number | null;
};

export type LinkedPage = { page: string; referringDomains: number; backlinks: number };

export type BrokenTarget = {
  page: string;
  status: number;
  referringDomains: number;
  /** The live page to redirect it to, when one fits. */
  redirectTo: string | null;
};

export type GapDomain = {
  domain: string;
  rank: number | null;
  spamScore: number | null;
  /** How many of the competitors it links to. */
  competitors: number;
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const numOrNull = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export function parseSummary(result: unknown): Summary | null {
  const r = obj(result);
  if (!Object.keys(r).length) return null;
  return {
    backlinks: num(r["backlinks"]),
    referringDomains: num(r["referring_domains"]),
    referringDomainsNofollow: num(r["referring_domains_nofollow"]),
    rank: numOrNull(r["rank"]),
    spamScore: numOrNull(r["backlinks_spam_score"]),
    brokenBacklinks: num(r["broken_backlinks"]),
    brokenPages: num(r["broken_pages"]),
  };
}

export function parseTimeseries(result: unknown): WeekPoint[] {
  return arr(obj(result)["items"])
    .map((i) => {
      const x = obj(i);
      return {
        date: String(x["date"] ?? "").slice(0, 10),
        newDomains: num(x["new_referring_domains"]),
        lostDomains: num(x["lost_referring_domains"]),
        newLinks: num(x["new_backlinks"]),
        lostLinks: num(x["lost_backlinks"]),
      };
    })
    .filter((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.date))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function parseDomains(result: unknown): LinkingDomain[] {
  return arr(obj(result)["items"])
    .map((i) => {
      const x = obj(i);
      return {
        domain: String(x["domain"] ?? ""),
        rank: numOrNull(x["rank"]),
        backlinks: num(x["backlinks"]),
        firstSeen: strOrNull(x["first_seen"])?.slice(0, 10) ?? null,
        lostDate: strOrNull(x["lost_date"])?.slice(0, 10) ?? null,
        spamScore: numOrNull(x["backlinks_spam_score"]),
      };
    })
    .filter((d) => d.domain);
}

export function parsePages(result: unknown): LinkedPage[] {
  return arr(obj(result)["items"])
    .map((i) => {
      const x = obj(i);
      const s = obj(x["page_summary"]);
      return {
        page: String(x["page"] ?? ""),
        referringDomains: num(s["referring_domains"] ?? s["referring_main_domains"]),
        backlinks: num(s["backlinks"]),
      };
    })
    .filter((p) => p.page);
}

/** Referring domains per page, from the bulk referring domains endpoint. */
export function parseBulkDomains(result: unknown): Map<string, number> {
  const out = new Map<string, number>();
  for (const i of arr(obj(result)["items"])) {
    const x = obj(i);
    const t = strOrNull(x["target"]);
    if (t) out.set(t, num(x["referring_domains"]));
  }
  return out;
}

/** Domains that link to the competitors, from a domain intersection result. */
export function parseGap(result: unknown, competitors: number): GapDomain[] {
  const out: GapDomain[] = [];
  for (const i of arr(obj(result)["items"])) {
    const inter = obj(obj(i)["domain_intersection"]);
    const entries = Object.values(inter).map(obj);
    if (!entries.length) continue;
    const domain = String(entries[0]!["target"] ?? entries[0]!["domain"] ?? "");
    if (!domain) continue;
    const ranks = entries.map((e) => numOrNull(e["rank"])).filter((r): r is number => r !== null);
    const spam = entries
      .map((e) => numOrNull(e["backlinks_spam_score"]))
      .filter((r): r is number => r !== null);
    out.push({
      domain,
      rank: ranks.length ? Math.max(...ranks) : null,
      spamScore: spam.length ? Math.max(...spam) : null,
      competitors: Math.min(competitors, entries.length),
    });
  }
  return out;
}

/** Likely spam or link farms are left out of outreach lists. */
export const SPAM_LIMIT = 30;

export function outreachList(list: GapDomain[], limit = 100): GapDomain[] {
  return list
    .filter((d) => d.spamScore === null || d.spamScore < SPAM_LIMIT)
    .sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0))
    .slice(0, limit);
}

function words(url: string): Set<string> {
  let path = url;
  try {
    path = new URL(url).pathname;
  } catch {
    // keep as is
  }
  return new Set(
    path
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !STOP.has(w)),
  );
}
const STOP = new Set([
  "the",
  "and",
  "for",
  "with",
  "what",
  "how",
  "are",
  "your",
  "you",
  "html",
  "php",
  "www",
  "blog",
  "category",
  "tag",
]);

/**
 * The live page that best matches a broken one by the words in its address,
 * or null when nothing shares enough. Ties go to the page earning more clicks.
 */
export function suggestRedirect(
  broken: string,
  live: Array<{ url: string; clicks: number }>,
): string | null {
  const a = words(broken);
  if (!a.size) return null;
  let best: { url: string; score: number; clicks: number } | null = null;
  for (const p of live) {
    if (p.url === broken) continue;
    const b = words(p.url);
    if (!b.size) continue;
    const shared = [...a].filter((w) => b.has(w)).length;
    const score = shared / (a.size + b.size - shared);
    if (
      shared > 0 &&
      (!best || score > best.score || (score === best.score && p.clicks > best.clicks))
    )
      best = { url: p.url, score, clicks: p.clicks };
  }
  return best && best.score >= 0.25 ? best.url : null;
}

/** Whether an HTTP status means the page is gone. */
export function isBroken(status: number): boolean {
  return status === 404 || status === 410 || (status >= 500 && status < 600);
}
