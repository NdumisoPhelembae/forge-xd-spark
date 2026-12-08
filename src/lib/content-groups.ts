// Content groups and topic clusters (8 December 2026): pages grouped by section
// or topic, and searches grouped by topic, each with clicks now against the
// four weeks before, so growth and decay show at the level owners plan at.
// Groups are suggested automatically and owners can add their own by address
// pattern. Files such as PDFs get their own group, because they earn clicks
// that cannot be tracked or turned into leads. Pure: safe in the browser and tests.
import { matchesSkip } from "./site-audit";
import { isBranded } from "./visibility-gap";

export type Metric = { clicks: number; impressions: number; position: number };

export type ItemStat = {
  /** A page address, or a search. */
  key: string;
  now: Metric;
  prev: Metric;
  /** Organic visits and key events from Google Analytics, for pages, when connected. */
  sessions?: number;
  prevSessions?: number;
  keyEvents?: number;
};

export type GroupKind = "custom" | "home" | "files" | "folder" | "topic" | "brand" | "other";
export type Trend = "growing" | "decaying" | "steady" | "new";

export type Group = {
  name: string;
  kind: GroupKind;
  /** Items in the group, most clicks first (capped for display; count is the full number). */
  items: ItemStat[];
  count: number;
  now: Metric;
  prev: Metric;
  sessions: number | null;
  prevSessions: number | null;
  keyEvents: number | null;
  trend: Trend;
  /** Change in clicks, and as a share of before when before was not zero. */
  change: number;
  changePct: number | null;
  /** The item that moved the group most in the direction of its trend. */
  lead: string | null;
};

export type GroupRule = { id?: number; name: string; patterns: string[] };

const EMPTY: Metric = { clicks: 0, impressions: 0, position: 0 };

/** Documents Google sends people to directly. */
export const FILE_RE = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|epub|zip)$/i;

export function pathOf(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname).toLowerCase();
  } catch {
    return url.toLowerCase().split(/[?#]/)[0]!;
  }
}

export function isFile(url: string): boolean {
  return FILE_RE.test(pathOf(url));
}

/**
 * Does an owner's pattern match a page? A pattern that starts with "/" is an
 * address, with * for any text ("/courses/*"); anything else is a word the
 * address contains ("order-block").
 */
export function matchesPattern(pattern: string, url: string): boolean {
  const p = pattern.trim().toLowerCase();
  if (!p) return false;
  if (p.startsWith("/"))
    return matchesSkip(p, url) || (p.endsWith("/*") && pathOf(url) === p.slice(0, -1));
  return pathOf(url).includes(p);
}

export function validPattern(pattern: string): boolean {
  const p = pattern.trim();
  return p.length >= 2 && p.length <= 200 && p !== "/*" && p !== "*";
}

function sum(items: ItemStat[], which: "now" | "prev"): Metric {
  let clicks = 0;
  let impressions = 0;
  let weighted = 0;
  for (const i of items) {
    const m = i[which];
    clicks += m.clicks;
    impressions += m.impressions;
    weighted += m.position * m.impressions;
  }
  return { clicks, impressions, position: impressions ? weighted / impressions : 0 };
}

export function trendOf(now: number, prev: number, compared = true): Trend {
  if (!compared) return "steady";
  if (prev === 0) return now > 0 ? "new" : "steady";
  const diff = now - prev;
  const enough = Math.max(5, prev * 0.1);
  if (diff >= enough) return "growing";
  if (diff <= -enough) return "decaying";
  return "steady";
}

/** A group from its items, with totals, trend and the item that moved it most. */
export function makeGroup(
  name: string,
  kind: GroupKind,
  items: ItemStat[],
  compared: boolean,
  cap = 50,
): Group {
  const sorted = [...items].sort(
    (a, b) => b.now.clicks - a.now.clicks || b.prev.clicks - a.prev.clicks,
  );
  const now = sum(items, "now");
  const prev = sum(items, "prev");
  const withGa = items.filter((i) => i.sessions !== undefined);
  const trend = trendOf(now.clicks, prev.clicks, compared);
  const change = now.clicks - prev.clicks;
  const moved = [...items].sort((a, b) =>
    trend === "decaying"
      ? a.now.clicks - a.prev.clicks - (b.now.clicks - b.prev.clicks)
      : b.now.clicks - b.prev.clicks - (a.now.clicks - a.prev.clicks),
  )[0];
  return {
    name,
    kind,
    items: sorted.slice(0, cap),
    count: items.length,
    now,
    prev,
    sessions: withGa.length ? withGa.reduce((n, i) => n + (i.sessions ?? 0), 0) : null,
    prevSessions: withGa.length ? withGa.reduce((n, i) => n + (i.prevSessions ?? 0), 0) : null,
    keyEvents: withGa.length ? withGa.reduce((n, i) => n + (i.keyEvents ?? 0), 0) : null,
    trend,
    change: compared ? change : 0,
    changePct: compared && prev.clicks > 0 ? Math.round((change / prev.clicks) * 100) : null,
    lead:
      compared && moved && (trend === "growing" || trend === "decaying" || trend === "new")
        ? moved.key
        : (sorted[0]?.key ?? null),
  };
}

// ---------- grouping by shared words ----------

const STOP = new Set(
  (
    "a an and are as at be by for from how i in is it its of on or our the this to was what when where which who why will with you your vs " +
    "do does did can should could would than then into about after before more most best top guide guides complete ultimate beginner " +
    "tip step way learn get make need use using new year near me my free online pdf html php www com " +
    "2023 2024 2025 2026 2027 page post blog"
  ).split(" "),
);

/** Lower case words, without stop words, with a plural "s" taken off. */
export function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w))
    .map((w) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .filter((w) => !STOP.has(w));
}

function phrasesOf(words: string[]): string[] {
  const out = new Set<string>();
  for (let i = 0; i < words.length; i++) {
    out.add(words[i]!);
    if (i + 1 < words.length) out.add(`${words[i]} ${words[i + 1]}`);
    if (i + 2 < words.length) out.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
  }
  return [...out].filter((p) => p.length >= 3);
}

const sentence = (p: string) => p.charAt(0).toUpperCase() + p.slice(1);

/**
 * Groups items by the phrase they share, most valuable first: a phrase needs
 * at least `min` items, longer phrases are preferred, and a phrase that would
 * swallow more than half of everything is too general to be a topic.
 */
export function groupByPhrases(
  items: Array<{ index: number; text: string; weight: number }>,
  min = 3,
  maxGroups = 15,
): Array<{ name: string; members: number[] }> {
  const phrases = new Map<number, string[]>();
  for (const it of items) phrases.set(it.index, phrasesOf(wordsOf(it.text)));
  const left = new Set(items.map((i) => i.index));
  const weightOf = new Map(items.map((i) => [i.index, i.weight]));
  const total = items.length;
  const out: Array<{ name: string; members: number[] }> = [];
  while (out.length < maxGroups) {
    const members = new Map<string, number[]>();
    for (const i of left)
      for (const p of phrases.get(i) ?? []) {
        const list = members.get(p);
        if (list) list.push(i);
        else members.set(p, [i]);
      }
    let best: { phrase: string; score: number; list: number[] } | null = null;
    for (const [phrase, list] of members) {
      if (list.length < min || list.length > Math.max(min, total * 0.5)) continue;
      const size = phrase.split(" ").length;
      const value = list.reduce((n, i) => n + (weightOf.get(i) ?? 0), 0) + list.length;
      const score = value * (size === 1 ? 1 : size === 2 ? 1.6 : 2);
      if (!best || score > best.score) best = { phrase, score, list };
    }
    if (!best) break;
    out.push({ name: sentence(best.phrase), members: best.list });
    for (const i of best.list) left.delete(i);
  }
  return out;
}

// ---------- pages ----------

const titleOf = (segment: string) => sentence(segment.replace(/[-_]+/g, " "));

/**
 * Pages into groups: the owner's own groups first, then the homepage, files,
 * folders with three or more pages, topics shared by three or more pages, and
 * everything else.
 */
export function groupPages(pages: ItemStat[], rules: GroupRule[], compared: boolean): Group[] {
  const out: Group[] = [];
  let left = [...pages];
  for (const rule of rules) {
    const hit = left.filter((p) => rule.patterns.some((pat) => matchesPattern(pat, p.key)));
    if (!hit.length) {
      out.push(makeGroup(rule.name, "custom", [], compared));
      continue;
    }
    out.push(makeGroup(rule.name, "custom", hit, compared));
    left = left.filter((p) => !hit.includes(p));
  }
  const take = (name: string, kind: GroupKind, test: (p: ItemStat) => boolean) => {
    const hit = left.filter(test);
    if (hit.length) {
      out.push(makeGroup(name, kind, hit, compared));
      left = left.filter((p) => !test(p));
    }
  };
  take("Homepage", "home", (p) => pathOf(p.key) === "/" || pathOf(p.key) === "");
  take("Files (PDF and documents)", "files", (p) => isFile(p.key));
  // Folders: the first part of the address, when three or more pages share it.
  const folders = new Map<string, ItemStat[]>();
  for (const p of left) {
    const parts = pathOf(p.key).split("/").filter(Boolean);
    if (parts.length < 2) continue;
    const list = folders.get(parts[0]!) ?? [];
    list.push(p);
    folders.set(parts[0]!, list);
  }
  const big = [...folders].filter(([, list]) => list.length >= 3);
  // On a bigger site, one folder holding nearly every page (such as /blog/) says
  // nothing: its pages are grouped by topic instead.
  if (!(big.length === 1 && big[0]![1].length > left.length * 0.8 && left.length >= 20))
    for (const [folder, list] of big.sort((a, b) => b[1].length - a[1].length)) {
      out.push(makeGroup(titleOf(folder), "folder", list, compared));
      left = left.filter((p) => !list.includes(p));
    }
  // Topics, from the words in each address.
  const topics = groupByPhrases(
    left.map((p, index) => ({
      index,
      text: pathOf(p.key).replace(/[/_.-]+/g, " "),
      weight: p.now.clicks + p.prev.clicks,
    })),
  );
  const used = new Set<number>();
  for (const t of topics) {
    out.push(
      makeGroup(
        t.name,
        "topic",
        t.members.map((i) => left[i]!),
        compared,
      ),
    );
    t.members.forEach((i) => used.add(i));
  }
  const rest = left.filter((_, i) => !used.has(i));
  if (rest.length) out.push(makeGroup("Other pages", "other", rest, compared));
  return out;
}

// ---------- searches ----------

/** Searches into topics: the brand first, then topics shared by three or more searches. */
export function groupQueries(
  queries: ItemStat[],
  brandTerms: string[],
  compared: boolean,
): Group[] {
  const out: Group[] = [];
  const brand = brandTerms.length ? queries.filter((q) => isBranded(q.key, brandTerms)) : [];
  if (brand.length) out.push(makeGroup("Your brand", "brand", brand, compared));
  const left = queries.filter((q) => !brand.includes(q));
  const topics = groupByPhrases(
    left.map((q, index) => ({ index, text: q.key, weight: q.now.clicks + q.prev.clicks })),
  );
  const used = new Set<number>();
  for (const t of topics) {
    out.push(
      makeGroup(
        t.name,
        "topic",
        t.members.map((i) => left[i]!),
        compared,
      ),
    );
    t.members.forEach((i) => used.add(i));
  }
  const rest = left.filter((_, i) => !used.has(i));
  if (rest.length) out.push(makeGroup("Other searches", "other", rest, compared));
  return out;
}

/** The order groups are shown in: most clicks first, with "Other" last. */
export function byClicks(groups: Group[]): Group[] {
  return [...groups].sort(
    (a, b) =>
      Number(a.kind === "other") - Number(b.kind === "other") ||
      b.now.clicks - a.now.clicks ||
      b.prev.clicks - a.prev.clicks,
  );
}

export { EMPTY as EMPTY_METRIC };

// ---------- content decay heatmap ----------

export type DecayRow = {
  page: string;
  /** Clicks per month, in the order of `months`. */
  clicks: number[];
  total: number;
  /** Best three months in a row, as a monthly average, and when they ended. */
  bestAvg: number;
  bestEnded: string | null;
  /** The last three months, as a monthly average. */
  recentAvg: number;
  /** How far the last three months are below the best three, 0 to 1. */
  drop: number;
  decaying: boolean;
};

export type DecayMatrix = { months: string[]; rows: DecayRow[] };

/** Calendar months, oldest first, ending with the month before `today`. */
export function lastMonths(today: string, count = 16): string[] {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const out: string[] = [];
  for (let i = count; i >= 1; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

/**
 * Pages by month. A page is decaying when its best three months averaged at
 * least `minClicks` a month, the best stretch ended before the last three
 * months, and the last three months are at least 40% below it.
 */
export function decayMatrix(
  cells: Array<{ page: string; month: string; clicks: number }>,
  months: string[],
  limit = 60,
  minClicks = 20,
): DecayMatrix {
  const index = new Map(months.map((m, i) => [m, i]));
  const byPage = new Map<string, number[]>();
  for (const c of cells) {
    const i = index.get(c.month);
    if (i === undefined) continue;
    const list = byPage.get(c.page) ?? months.map(() => 0);
    list[i]! += c.clicks;
    byPage.set(c.page, list);
  }
  const rows: DecayRow[] = [];
  for (const [page, clicks] of byPage) {
    const total = clicks.reduce((n, v) => n + v, 0);
    if (!total) continue;
    let bestAvg = 0;
    let bestEnd = -1;
    for (let i = 2; i < clicks.length; i++) {
      const avg = (clicks[i]! + clicks[i - 1]! + clicks[i - 2]!) / 3;
      if (avg > bestAvg) {
        bestAvg = avg;
        bestEnd = i;
      }
    }
    const n = clicks.length;
    const recentAvg = n >= 3 ? (clicks[n - 1]! + clicks[n - 2]! + clicks[n - 3]!) / 3 : 0;
    const drop = bestAvg > 0 ? Math.max(0, 1 - recentAvg / bestAvg) : 0;
    rows.push({
      page,
      clicks,
      total,
      bestAvg: Math.round(bestAvg),
      bestEnded: bestEnd >= 0 ? months[bestEnd]! : null,
      recentAvg: Math.round(recentAvg),
      drop: Math.round(drop * 100) / 100,
      decaying: bestAvg >= minClicks && bestEnd < n - 3 && drop >= 0.4,
    });
  }
  // The pages that matter most, plus every decaying one among the next.
  const top = rows.sort((a, b) => b.total - a.total).slice(0, limit * 2);
  const keep = [...top.slice(0, limit), ...top.slice(limit).filter((r) => r.decaying)];
  return { months, rows: keep };
}
