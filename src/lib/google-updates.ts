// Google updates: how a site did after each Google ranking update. Google's
// own list (Search Status Dashboard), and for each update the 56 days before
// its start against the 56 days after: clicks, impressions, click through
// rate, position, brand and non brand, pages and searches that won or lost,
// and AI assistant visits from Google Analytics. Pure functions, safe on the
// client and the server. Rules: docs/seo-tool-build-guide.md, section 3.6.
import { isBranded } from "./visibility-gap";

export const UPDATE_WINDOW_DAYS = 56;
/** An early read shows once this many days after the start have settled. */
export const EARLY_READ_DAYS = 7;
export const FEED_URL = "https://status.search.google.com/incidents.json";

export type UpdateKind = "core" | "spam" | "reviews" | "helpful" | "other";

export type GoogleUpdate = {
  id: string;
  title: string;
  kind: UpdateKind;
  /** Rollout start and end (YYYY-MM-DD); end is null while rolling out. */
  begin: string;
  end: string | null;
};

const ymd = (iso: string) => iso.slice(0, 10);

export function kindOf(title: string): UpdateKind {
  const t = title.toLowerCase();
  if (t.includes("core")) return "core";
  if (t.includes("spam")) return "spam";
  if (t.includes("review")) return "reviews";
  if (t.includes("helpful")) return "helpful";
  return "other";
}

/** Ranking updates from Google's feed, newest first. Outages (crawling, indexing, serving) are left out. */
export function parseFeed(input: unknown): GoogleUpdate[] {
  if (!Array.isArray(input)) return [];
  const out: GoogleUpdate[] = [];
  for (const raw of input as Array<Record<string, unknown>>) {
    const service = String(raw["service_name"] ?? "");
    const title = String(raw["external_desc"] ?? "").trim();
    const begin = String(raw["begin"] ?? "");
    if (!title || !/^\d{4}-\d{2}-\d{2}/.test(begin)) continue;
    if (service && !/ranking/i.test(service)) continue;
    if (!/update/i.test(title)) continue;
    const end =
      typeof raw["end"] === "string" && /^\d{4}-\d{2}-\d{2}/.test(raw["end"])
        ? ymd(raw["end"])
        : null;
    out.push({
      id: String(raw["id"] ?? `${ymd(begin)}-${title}`).slice(0, 60),
      title: title.slice(0, 200),
      kind: kindOf(title),
      begin: ymd(begin),
      end,
    });
  }
  return out.sort((a, b) => b.begin.localeCompare(a.begin));
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export type UpdateWindows = {
  before: { start: string; end: string };
  after: { start: string; end: string };
  /** Settled days after the start that are measured (up to 56). */
  days: number;
  final: boolean;
};

/**
 * The windows for an update: the days after its start that have settled (up to
 * 56) against the same number of days up to and including its start. Null
 * while fewer than 7 days have settled.
 */
export function updateWindows(begin: string, lastSettled: string): UpdateWindows | null {
  const available = Math.floor(
    (Date.parse(`${lastSettled}T00:00:00Z`) - Date.parse(`${begin}T00:00:00Z`)) / 86_400_000,
  );
  const days = Math.min(UPDATE_WINDOW_DAYS, available);
  if (days < EARLY_READ_DAYS) return null;
  return {
    before: { start: addDays(begin, -(days - 1)), end: begin },
    after: { start: addDays(begin, 1), end: addDays(begin, days) },
    days,
    final: days === UPDATE_WINDOW_DAYS,
  };
}

/** Days until the full 56 day read, from the last settled day. */
export function daysToFinal(begin: string, lastSettled: string): number {
  const available =
    (Date.parse(`${lastSettled}T00:00:00Z`) - Date.parse(`${begin}T00:00:00Z`)) / 86_400_000;
  return Math.max(0, Math.ceil(UPDATE_WINDOW_DAYS - available));
}

export type Metrics = { clicks: number; impressions: number; ctr: number; position: number };
export type Row = { key: string; clicks: number; impressions: number; position: number };

export type Mover = {
  key: string;
  clicksBefore: number;
  clicksAfter: number;
  impressionsBefore: number;
  impressionsAfter: number;
  positionBefore: number | null;
  positionAfter: number | null;
};

export type AiVisits = {
  before: number;
  after: number;
  byAssistant: Array<{ name: string; before: number; after: number }>;
};

export type UpdateImpact = {
  windows: UpdateWindows;
  before: Metrics;
  after: Metrics;
  brand: { before: number; after: number };
  nonBrand: { before: number; after: number };
  pagesUp: Mover[];
  pagesDown: Mover[];
  searchesUp: Mover[];
  searchesDown: Mover[];
  /** Pages that ranked after the update but had no clicks or impressions before. */
  newPages: number;
  /** Pages that had impressions before and none after. */
  lostPages: number;
  /** From Google Analytics, when connected. */
  ai: AiVisits | null;
};

const LIST = 10;
/** A page or search needs this many clicks in one window to count as a mover. */
export const MIN_MOVER_CLICKS = 10;

function movers(before: Row[], after: Row[]): { up: Mover[]; down: Mover[] } {
  const b = new Map(before.map((r) => [r.key, r]));
  const a = new Map(after.map((r) => [r.key, r]));
  const all: Mover[] = [];
  for (const key of new Set([...b.keys(), ...a.keys()])) {
    const x = b.get(key);
    const y = a.get(key);
    const clicksBefore = x?.clicks ?? 0;
    const clicksAfter = y?.clicks ?? 0;
    if (Math.max(clicksBefore, clicksAfter) < MIN_MOVER_CLICKS) continue;
    all.push({
      key,
      clicksBefore,
      clicksAfter,
      impressionsBefore: x?.impressions ?? 0,
      impressionsAfter: y?.impressions ?? 0,
      positionBefore: x ? Math.round(x.position * 10) / 10 : null,
      positionAfter: y ? Math.round(y.position * 10) / 10 : null,
    });
  }
  const delta = (m: Mover) => m.clicksAfter - m.clicksBefore;
  return {
    up: all
      .filter((m) => delta(m) > 0)
      .sort((p, q) => delta(q) - delta(p))
      .slice(0, LIST),
    down: all
      .filter((m) => delta(m) < 0)
      .sort((p, q) => delta(p) - delta(q))
      .slice(0, LIST),
  };
}

export function computeImpact(input: {
  windows: UpdateWindows;
  before: Metrics;
  after: Metrics;
  pagesBefore: Row[];
  pagesAfter: Row[];
  queriesBefore: Row[];
  queriesAfter: Row[];
  brandTerms: string[];
  ai?: AiVisits | null;
}): UpdateImpact {
  const pages = movers(input.pagesBefore, input.pagesAfter);
  const nonBrand = (rows: Row[]) => rows.filter((r) => !isBranded(r.key, input.brandTerms));
  const queries = movers(nonBrand(input.queriesBefore), nonBrand(input.queriesAfter));
  const split = (rows: Row[]) => {
    let brand = 0;
    let other = 0;
    for (const r of rows) {
      if (isBranded(r.key, input.brandTerms)) brand += r.clicks;
      else other += r.clicks;
    }
    return { brand, other };
  };
  const sb = split(input.queriesBefore);
  const sa = split(input.queriesAfter);
  const pb = new Set(input.pagesBefore.filter((p) => p.impressions > 0).map((p) => p.key));
  const pa = new Set(input.pagesAfter.filter((p) => p.impressions > 0).map((p) => p.key));
  return {
    windows: input.windows,
    before: input.before,
    after: input.after,
    brand: { before: sb.brand, after: sa.brand },
    nonBrand: { before: sb.other, after: sa.other },
    pagesUp: pages.up,
    pagesDown: pages.down,
    searchesUp: queries.up,
    searchesDown: queries.down,
    newPages: [...pa].filter((p) => !pb.has(p)).length,
    lostPages: [...pb].filter((p) => !pa.has(p)).length,
    ai: input.ai ?? null,
  };
}

/** Relative change, or null when there was nothing before. */
export function change(before: number, after: number): number | null {
  return before > 0 ? after / before - 1 : null;
}

export type Verdict = "gained" | "lost" | "held";

/** Gained or lost when clicks moved 5% or more; otherwise held. */
export function verdictOf(impact: Pick<UpdateImpact, "before" | "after">): Verdict {
  const c = change(impact.before.clicks, impact.after.clicks);
  if (c === null) return impact.after.clicks > 0 ? "gained" : "held";
  return c >= 0.05 ? "gained" : c <= -0.05 ? "lost" : "held";
}

/** One plain sentence on what happened, for the card, the digest and the connector. */
export function impactSentence(i: UpdateImpact): string {
  const pct = (v: number | null) =>
    v === null ? "new" : `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`;
  const parts = [
    `clicks ${pct(change(i.before.clicks, i.after.clicks))}`,
    `impressions ${pct(change(i.before.impressions, i.after.impressions))}`,
    `click through rate ${(i.before.ctr * 100).toFixed(1)}% to ${(i.after.ctr * 100).toFixed(1)}%`,
    `average position ${i.before.position.toFixed(1)} to ${i.after.position.toFixed(1)}`,
  ];
  const nb = change(i.nonBrand.before, i.nonBrand.after);
  const b = change(i.brand.before, i.brand.after);
  const brandNote =
    nb !== null && b !== null
      ? ` Non brand clicks ${pct(nb)}, brand clicks ${pct(b)}.`
      : nb !== null
        ? ` Non brand clicks ${pct(nb)}.`
        : "";
  return `${parts.join(", ")}.${brandNote}`.replace(/^./, (c) => c.toUpperCase());
}
