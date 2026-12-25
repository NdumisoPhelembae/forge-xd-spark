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

/** The id an entry is stored under. */
const feedId = (raw: Record<string, unknown>, title: string, begin: string) =>
  String(raw["id"] ?? `${ymd(begin)}-${title}`).slice(0, 60);

export function kindOf(title: string): UpdateKind {
  const t = title.toLowerCase();
  if (t.includes("core")) return "core";
  if (t.includes("spam")) return "spam";
  if (t.includes("review")) return "reviews";
  if (t.includes("helpful")) return "helpful";
  return "other";
}

const MONTHS =
  "january february march april may june july august september october november december".split(
    " ",
  );

/**
 * The day an update really started, or null when Google has only announced it.
 * Since November 2026 Google lists core updates before they start: the entry's
 * own begin is then the announcement, and a later line says "Released the ...
 * update on December 2, 2026" (sometimes posted two weeks after that day).
 */
export function startOf(title: string, begin: string, notes: unknown): string | null {
  const list = (Array.isArray(notes) ? notes : []) as Array<Record<string, unknown>>;
  const text = (n: Record<string, unknown>) => String(n["text"] ?? "").trim();
  // An update named after a month that starts later than the entry was announced early.
  const named = /^([a-z]+) (\d{4})\b/i.exec(title);
  const month = named ? MONTHS.indexOf(named[1]!.toLowerCase()) + 1 : 0;
  const early = month > 0 && `${named![2]}-${String(month).padStart(2, "0")}` > begin.slice(0, 7);
  if (!early && !list.some((n) => /\bpre-?announced\b/i.test(text(n)))) return ymd(begin);
  const release = list.find((n) => /^\W*released\b/i.test(text(n)));
  if (!release) return null;
  const said = /\bon ([a-z]+) (\d{1,2}), (\d{4})/i.exec(text(release));
  const m = said ? MONTHS.indexOf(said[1]!.toLowerCase()) + 1 : 0;
  if (said && m) return `${said[3]}-${String(m).padStart(2, "0")}-${said[2]!.padStart(2, "0")}`;
  const when = String(release["when"] ?? release["created"] ?? "");
  return /^\d{4}-\d{2}-\d{2}/.test(when) ? ymd(when) : null;
}

/** Ranking updates from Google's feed that have started, newest first. Outages (crawling, indexing, serving) are left out. */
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
    const start = startOf(title, begin, raw["updates"]);
    if (!start) continue;
    const end =
      typeof raw["end"] === "string" && /^\d{4}-\d{2}-\d{2}/.test(raw["end"])
        ? ymd(raw["end"])
        : null;
    out.push({
      id: feedId(raw, title, begin),
      title: title.slice(0, 200),
      kind: kindOf(title),
      begin: start,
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

export type Split = { item: string; before: number; after: number };

export type CompetitorMove = {
  domain: string;
  /** You, rather than a competitor. */
  you: boolean;
  up: number;
  down: number;
  same: number;
};

export type AiOverviewChange = {
  /** Tracked keywords checked both before and after. */
  keywords: number;
  withOverviewBefore: number;
  withOverviewAfter: number;
  citedBefore: number;
  citedAfter: number;
};

export type UpdateImpact = {
  windows: UpdateWindows;
  /** Clicks by first folder of the page address, the biggest 15 (measured from 3 December 2026). */
  sections?: Split[];
  /** Pages that lost 20% or more of at least 10 clicks, and pages that gained as much. */
  lostList?: string[];
  wonList?: string[];
  /** Clicks by device and by top country. */
  devices?: Split[];
  countries?: Split[];
  /** Clicks in the same windows a year earlier (52 weeks), when the data reaches. */
  lastYear?: { before: number; after: number } | null;
  /** Tracked keywords in the Competitors tab: who moved up and down over the update. */
  competitors?: CompetitorMove[] | null;
  /** AI Overviews on tracked keywords before and after. */
  aiOverview?: AiOverviewChange | null;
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

/** The first folder of a page address: /blog/ for /blog/lot-size, / for the homepage and top pages. */
export function sectionOf(url: string): string {
  let path = url;
  try {
    path = new URL(url).pathname;
  } catch {
    // Already a path.
  }
  const parts = path.split("/").filter(Boolean);
  return parts.length > 1 ? `/${parts[0]}/` : "/";
}

function sectionsOf(before: Row[], after: Row[]): Split[] {
  const map = new Map<string, Split>();
  const add = (rows: Row[], key: "before" | "after") => {
    for (const r of rows) {
      const item = sectionOf(r.key);
      const s = map.get(item) ?? { item, before: 0, after: 0 };
      s[key] += r.clicks;
      map.set(item, s);
    }
  };
  add(before, "before");
  add(after, "after");
  return [...map.values()]
    .sort((a, b) => Math.max(b.before, b.after) - Math.max(a.before, a.after))
    .slice(0, 15);
}

function changedPages(before: Row[], after: Row[], dir: 1 | -1): string[] {
  const a = new Map(after.map((r) => [r.key, r.clicks]));
  const b = new Map(before.map((r) => [r.key, r.clicks]));
  const keys = new Set([...a.keys(), ...b.keys()]);
  const out: Array<[string, number]> = [];
  for (const k of keys) {
    const x = b.get(k) ?? 0;
    const y = a.get(k) ?? 0;
    if (Math.max(x, y) < MIN_MOVER_CLICKS) continue;
    const c = x > 0 ? y / x - 1 : 1;
    if (dir < 0 ? c <= -0.2 : c >= 0.2) out.push([k, Math.abs(y - x)]);
  }
  return out
    .sort((p, q) => q[1] - p[1])
    .slice(0, 100)
    .map(([k]) => k);
}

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
  devices?: Split[];
  countries?: Split[];
  lastYear?: { before: number; after: number } | null;
  competitors?: CompetitorMove[] | null;
  aiOverview?: AiOverviewChange | null;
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
    sections: sectionsOf(input.pagesBefore, input.pagesAfter),
    lostList: changedPages(input.pagesBefore, input.pagesAfter, -1),
    wonList: changedPages(input.pagesBefore, input.pagesAfter, 1),
    devices: input.devices ?? [],
    countries: input.countries ?? [],
    lastYear: input.lastYear ?? null,
    competitors: input.competitors ?? null,
    aiOverview: input.aiOverview ?? null,
  };
}

/**
 * Change in clicks after allowing for the season: the update's change divided
 * by the change over the same weeks a year earlier. Null without last year.
 */
export function seasonalChange(
  i: Pick<UpdateImpact, "before" | "after" | "lastYear">,
): number | null {
  const ly = i.lastYear;
  if (!ly || ly.before <= 0 || ly.after <= 0 || i.before.clicks <= 0) return null;
  return i.after.clicks / i.before.clicks / (ly.after / ly.before) - 1;
}

/** Splits from rows keyed by device or country: the top n by clicks in either window. */
export function splitOf(before: Row[], after: Row[], n: number): Split[] {
  const map = new Map<string, Split>();
  for (const r of before)
    map.set(r.key.toLowerCase(), { item: r.key.toLowerCase(), before: r.clicks, after: 0 });
  for (const r of after) {
    const s = map.get(r.key.toLowerCase()) ?? { item: r.key.toLowerCase(), before: 0, after: 0 };
    s.after = r.clicks;
    map.set(s.item, s);
  }
  return [...map.values()]
    .sort((a, b) => Math.max(b.before, b.after) - Math.max(a.before, a.after))
    .slice(0, n);
}

/** Who moved up and down on tracked keywords between two snapshots of the same keyword. */
export function competitorMoves(
  pairs: Array<{
    before: { you: number | null; competitors: Array<{ domain: string; rank: number | null }> };
    after: { you: number | null; competitors: Array<{ domain: string; rank: number | null }> };
  }>,
  depth = 20,
): CompetitorMove[] {
  const out = new Map<string, CompetitorMove>();
  const tally = (domain: string, you: boolean, b: number | null, a: number | null) => {
    const m = out.get(domain) ?? { domain, you, up: 0, down: 0, same: 0 };
    const x = b ?? depth + 1;
    const y = a ?? depth + 1;
    if (y < x) m.up += 1;
    else if (y > x) m.down += 1;
    else m.same += 1;
    out.set(domain, m);
  };
  for (const p of pairs) {
    tally("you", true, p.before.you, p.after.you);
    for (const c of p.after.competitors) {
      const b = p.before.competitors.find((x) => x.domain === c.domain);
      if (b) tally(c.domain, false, b.rank, c.rank);
    }
  }
  return [...out.values()].sort((a, b) => Number(b.you) - Number(a.you) || b.up - a.up);
}

/** Relative change, or null when there was nothing before. */
export function change(before: number, after: number): number | null {
  return before > 0 ? after / before - 1 : null;
}

export type Verdict = "gained" | "lost" | "held" | "no_data";

/** Gained or lost when clicks moved 5% or more; otherwise held. */
export function verdictOf(impact: Pick<UpdateImpact, "before" | "after">): Verdict {
  // No saved data before the update: there is nothing to compare against.
  if (impact.before.clicks === 0 && impact.before.impressions === 0) return "no_data";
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
