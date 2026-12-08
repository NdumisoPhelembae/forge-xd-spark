// Google and Bing side by side (9 December 2026): searches one engine ranks
// well and the other does not, and pages that earn Google clicks but Bing never
// shows. The engines are compared, never added together. Pure.

export type EngineRow = { key: string; clicks: number; impressions: number; position: number };

export type Split = {
  query: string;
  bing: EngineRow | null;
  google: EngineRow | null;
};

const norm = (q: string) => q.trim().toLowerCase().replace(/\s+/g, " ");

/** A page address without scheme, www or trailing slash, so both engines' forms match. */
export function pageKey(url: string): string {
  return url
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "");
}

function byKey(rows: EngineRow[], key: (k: string) => string): Map<string, EngineRow> {
  const out = new Map<string, EngineRow>();
  for (const r of rows) {
    const k = key(r.key);
    const m = out.get(k);
    if (!m) out.set(k, { ...r, key: k });
    else {
      const imp = m.impressions + r.impressions;
      m.position = imp ? (m.position * m.impressions + r.position * r.impressions) / imp : 0;
      m.clicks += r.clicks;
      m.impressions = imp;
    }
  }
  return out;
}

/**
 * Searches Bing ranks in its top 5 that Google ranks 10th or lower (Google is
 * where the bigger win usually is), and searches Google ranks in its top 5
 * that Bing shows but ranks 10th or lower.
 */
export function compareEngines(
  google: EngineRow[],
  bing: EngineRow[],
  limit = 15,
): { betterOnBing: Split[]; betterOnGoogle: Split[] } {
  const g = byKey(google, norm);
  const b = byKey(bing, norm);
  const betterOnBing: Split[] = [];
  for (const [q, br] of b) {
    const gr = g.get(q);
    if (
      br.impressions >= 5 &&
      br.position > 0 &&
      br.position <= 5 &&
      gr &&
      gr.impressions >= 10 &&
      gr.position >= 10
    )
      betterOnBing.push({ query: q, bing: br, google: gr });
  }
  const betterOnGoogle: Split[] = [];
  for (const [q, gr] of g) {
    if (!(gr.position > 0 && gr.position <= 5 && gr.clicks >= 5)) continue;
    // A search missing from Bing's report is not evidence: far fewer people search
    // on Bing, so many searches never appear there at all. Only searches Bing
    // actually shows, and ranks low, count (9 December 2026).
    const br = b.get(q);
    if (br && br.impressions >= 5 && br.position >= 10)
      betterOnGoogle.push({ query: q, bing: br, google: gr });
  }
  return {
    betterOnBing: betterOnBing
      .sort((x, y) => y.google!.impressions - x.google!.impressions)
      .slice(0, limit),
    betterOnGoogle: betterOnGoogle
      .sort((x, y) => y.google!.clicks - x.google!.clicks)
      .slice(0, limit),
  };
}

/** Pages with Google clicks that Bing has not shown at all in the weeks compared. */
export function missingOnBing(
  googlePages: EngineRow[],
  bingPages: EngineRow[],
  // Bing sends a small share of Google's searches, so a page needs enough Google
  // clicks before Bing showing it nowhere means something.
  minClicks = 10,
  limit = 25,
): EngineRow[] {
  const seen = new Set(bingPages.filter((p) => p.impressions > 0).map((p) => pageKey(p.key)));
  return googlePages
    .filter((p) => p.clicks >= minClicks && !seen.has(pageKey(p.key)))
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, limit);
}

// ---------- Bing's crawl ----------

export type CrawlKind = "not_found" | "server_error" | "blocked" | "unreachable" | "malware";

export type CrawlIssue = { url: string; httpCode: number; inLinks: number; kind: CrawlKind };

/** Bing's crawl issue flags, as its API documents them. */
const FLAG = {
  code4xx: 4,
  code5xx: 8,
  blockedByRobots: 16,
  malware: 32,
  importantBlocked: 64,
  dns: 128,
  timeout: 256,
};

/**
 * One kind per address, worst first. Redirects alone are left out: a redirect
 * is often intended, and the site audit already lists internal links to them.
 */
export function crawlKind(httpCode: number, flags: number): CrawlKind | null {
  if (flags & FLAG.malware) return "malware";
  if (httpCode >= 500 || flags & FLAG.code5xx) return "server_error";
  if ((httpCode >= 400 && httpCode < 500) || flags & FLAG.code4xx) return "not_found";
  if (flags & (FLAG.dns | FLAG.timeout)) return "unreachable";
  if (flags & FLAG.importantBlocked) return "blocked";
  return null;
}

export const CRAWL_ORDER: CrawlKind[] = [
  "malware",
  "server_error",
  "not_found",
  "unreachable",
  "blocked",
];
