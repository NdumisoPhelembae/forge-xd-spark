// Competitor Keyword Matrix (ForgeXD Competitor Keyword Matrix and course
// notes). Gap types, priority, strategy and history comparisons. Pure
// functions for the browser and the server. Rules: docs/seo-tool-build-guide.md,
// section 2.8.

export const GAP_TYPES = ["Dominated", "Untapped", "Defend", "Contest"] as const;
export type GapType = (typeof GAP_TYPES)[number];
export const INTENTS = ["Transactional", "Informational", "Navigational"] as const;
export type Intent = (typeof INTENTS)[number];
export type Priority = "High" | "Mid" | "Low";

// ForgeXD sells worldwide: the first country is only a fallback. The default for
// a site is the country its Search Console impressions come from most (mainCountry).
export const COUNTRIES = [
  { code: 2840, name: "United States", iso3: "usa" },
  { code: 2826, name: "United Kingdom", iso3: "gbr" },
  { code: 2124, name: "Canada", iso3: "can" },
  { code: 2036, name: "Australia", iso3: "aus" },
  { code: 2372, name: "Ireland", iso3: "irl" },
  { code: 2554, name: "New Zealand", iso3: "nzl" },
  { code: 2356, name: "India", iso3: "ind" },
  { code: 2784, name: "United Arab Emirates", iso3: "are" },
  { code: 2710, name: "South Africa", iso3: "zaf" },
  { code: 2566, name: "Nigeria", iso3: "nga" },
  { code: 2404, name: "Kenya", iso3: "ken" },
  { code: 2288, name: "Ghana", iso3: "gha" },
] as const;

/** The country code for a Search Console country (three letters), if it is one we track. */
export function countryForIso3(iso3: string): number | null {
  return COUNTRIES.find((c) => c.iso3 === iso3.toLowerCase())?.code ?? null;
}
export type Device = "mobile" | "desktop";

/** What each gap type means for you, in plain words (the framework names read both ways). */
export const MEANING: Record<GapType, string> = {
  Dominated: "A competitor holds the top 3 and you do not. They dominate this search.",
  Untapped: "Nobody you track is in the top 10 yet.",
  Defend: "You hold the top 3 and no competitor is above you.",
  Contest: "You and your competitors share the page, with no clear leader.",
};

export const STRATEGY: Record<GapType, { strategy: string; outcome: string }> = {
  Dominated: {
    strategy: "Close the gap with deeper, more specific content than the pages in the top 3.",
    outcome: "Win clicks a competitor holds today with a niche specific angle.",
  },
  Untapped: {
    strategy: "Publish first and most completely, before competitors enter.",
    outcome: "First mover authority on a search nobody serves well yet.",
  },
  Defend: {
    strategy: "Refresh, interlink and add media to hold the position.",
    outcome: "Keep the top 3 position and stop competitors moving in.",
  },
  Contest: {
    strategy: "Differentiate on depth and business framing.",
    outcome: "Break out of the pack where nobody dominates yet.",
  },
};

const TRANSACTIONAL =
  /\b(buy|price|prices|pricing|cost|costs|cheap|best|top|hire|near me|for sale|discount|coupon|deal|course|courses|service|services|agency|company|companies|provider|software|tool|tools|app|platform|broker|brokers|account|sign up|signup|review|reviews|vs|versus|alternative|alternatives)\b/i;

export function guessIntent(keyword: string, brandWords: string[] = []): Intent {
  const k = keyword.toLowerCase();
  if (brandWords.some((b) => b && k.includes(b.toLowerCase()))) return "Navigational";
  if (/\b(login|log in|sign in|website|official)\b/.test(k)) return "Navigational";
  return TRANSACTIONAL.test(k) ? "Transactional" : "Informational";
}

/** One host form for comparing domains: lower case, no www. */
export function hostKey(domain: string): string {
  return domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .split("/")[0]!
    .replace(/^www\./, "");
}

export type SerpItem = { rank: number; domain: string; url: string; title: string };

/** Best organic position for a domain (its subdomains count too), or null if not in the results. */
export function rankFor(items: SerpItem[], domain: string): number | null {
  const host = hostKey(domain);
  let best: number | null = null;
  for (const i of items) {
    const d = hostKey(i.domain);
    if (d === host || d.endsWith(`.${host}`)) if (best === null || i.rank < best) best = i.rank;
  }
  return best;
}

/**
 * Gap type (Competitor Keyword Matrix): Dominated when a competitor is in 1 to 3
 * and you are absent or below 5; Untapped when nobody is in the top 10; Defend
 * when you are in 1 to 3 and no competitor is above you; Contest otherwise.
 */
export function classifyGap(you: number | null, competitors: Array<number | null>): GapType {
  const comps = competitors.filter((c): c is number => c !== null);
  const bestComp = comps.length ? Math.min(...comps) : null;
  if (you !== null && you <= 3) return bestComp !== null && bestComp < you ? "Contest" : "Defend";
  if (bestComp !== null && bestComp <= 3 && (you === null || you > 5)) return "Dominated";
  const inTop10 = [you, ...comps].some((r) => r !== null && r <= 10);
  if (!inTop10) return "Untapped";
  return "Contest";
}

/**
 * Priority: High when volume is above 5,000, intent is transactional and a
 * competitor is in the picture; Mid at 1,000 to 5,000, or informational with
 * volume above that; Low under 1,000.
 */
export function priorityFor(volume: number | null, intent: Intent, gap: GapType): Priority {
  if (volume === null || volume < 1000) return "Low";
  if (volume > 5000 && intent === "Transactional" && gap !== "Untapped") return "High";
  return "Mid";
}

export type MatrixRow = {
  keywordId: number;
  keyword: string;
  intent: Intent;
  volume: number | null;
  cpc: number | null;
  you: number | null;
  competitors: Array<number | null>;
  gap: GapType | null;
  priority: Priority | null;
  checkedOn: string | null;
  /** Your position at the comparison date, when there is one. */
  before: { on: string; you: number | null; gap: GapType } | null;
  yourUrl: string | null;
  /** How many organic positions the latest check covered (up to 20). */
  checkedTop: number | null;
  /** What else Google showed on the latest check: AI Overview and its sources, snippet, ads. */
  features?: import("./serp-features").SerpFeatures | null;
};

/**
 * The gap explained for one keyword: who holds it and what to do, naming the
 * competitor for Dominated and your own page when you already rank.
 */
export function gapExplained(
  row: Pick<MatrixRow, "gap" | "you" | "competitors">,
  domains: string[],
): { badge: string; detail: string } | null {
  if (!row.gap) return null;
  const ranked = row.competitors
    .map((rank, i) => ({
      rank,
      domain: domains[i] ?? `Competitor ${String.fromCharCode(65 + i)}`,
      letter: String.fromCharCode(65 + i),
    }))
    .filter((c): c is { rank: number; domain: string; letter: string } => c.rank !== null)
    .sort((a, b) => a.rank - b.rank);
  const best = ranked[0];
  const you = row.you === null ? "you are not in the top 20" : `you are at ${row.you}`;
  switch (row.gap) {
    case "Dominated":
      return {
        badge: best ? `Dominated by ${best.domain}` : "Dominated",
        detail: best
          ? `${best.domain} dominates at position ${best.rank}; ${you}. ${STRATEGY.Dominated.strategy}`
          : STRATEGY.Dominated.strategy,
      };
    case "Defend":
      return {
        badge: "You lead: defend",
        detail: `You hold position ${row.you}. ${STRATEGY.Defend.strategy}`,
      };
    case "Untapped":
      return {
        badge: "Untapped",
        detail:
          row.you !== null
            ? `Nobody you track is in the top 10. Your page is at ${row.you}: strengthen it to get there first.`
            : STRATEGY.Untapped.strategy,
      };
    default: {
      // Three cases the framework leaves to Contest, each said plainly.
      if (best && row.you !== null && row.you <= 3 && best.rank < row.you)
        return {
          badge: `Contest with ${best.letter}`,
          detail: `You are in the top 3 at ${row.you}, but ${best.domain} is above you at ${best.rank}. Study what their page covers that yours does not, then add it to move up.`,
        };
      if (best && best.rank <= 3 && row.you !== null && row.you <= 5)
        return {
          badge: `Contest with ${best.letter}`,
          detail: `${best.domain} is at ${best.rank} and you are close behind at ${row.you}. One strong update can overtake them: ${STRATEGY.Contest.strategy.toLowerCase()}`,
        };
      return {
        badge: "Contest",
        detail: `Nobody you track holds the top 3; ${you}${best ? ` and ${best.domain} is at ${best.rank}` : ""}. The top spots are open: ${STRATEGY.Contest.strategy.toLowerCase()}`,
      };
    }
  }
}

export type PositionBand = "top3" | "page1" | "beyond";

/** Top 3 (green), page one 4 to 10 (amber), past page one or absent (red). */
export function positionBand(rank: number | null): PositionBand {
  if (rank === null || rank > 10) return "beyond";
  return rank <= 3 ? "top3" : "page1";
}

/** Positive when you moved up (a smaller position number), null when it cannot be compared. */
export function movement(now: number | null, before: number | null): number | null {
  if (now === null && before === null) return null;
  const n = now ?? 101;
  const b = before ?? 101;
  return b - n;
}

export function matrixCsv(
  rows: MatrixRow[],
  competitors: string[],
): { header: string[]; rows: Array<Array<string | number>> } {
  return {
    header: [
      "Keyword",
      "Your Brand",
      ...competitors.map((c, i) => `Competitor ${String.fromCharCode(65 + i)} (${c})`),
      "Search Volume",
      "CPC (USD)",
      "Intent",
      "Gap Type",
      "Priority",
      "Recommended Strategy",
      "Expected Outcome",
      "Checked",
    ],
    rows: rows.map((r) => [
      r.keyword,
      r.you ?? "",
      ...competitors.map((_, i) => r.competitors[i] ?? ""),
      r.volume ?? "",
      r.cpc ?? "",
      r.intent,
      r.gap ?? "",
      r.priority ?? "",
      r.gap ? STRATEGY[r.gap].strategy : "",
      r.gap ? STRATEGY[r.gap].outcome : "",
      r.checkedOn ?? "",
    ]),
  };
}

export function cleanKeyword(raw: unknown): string {
  return typeof raw === "string"
    ? raw
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s'&.+-]/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 120)
    : "";
}
