// Gap tracker and content calendar (SOP-002 Social Listening for SEO, with the
// columns of the ForgeXD SEO Content Calendar). Pure functions shared by the
// browser and the server. Rules: docs/seo-tool-build-guide.md, section 2.9.
import { overlap, terms } from "./geo-check";

export const LOG_TYPES = ["Brand", "Competitor", "Audience question", "Gap"] as const;
export type LogType = (typeof LOG_TYPES)[number];

export const PLATFORM_SUGGESTIONS = [
  "Reddit",
  "Quora",
  "Facebook group",
  "Forum",
  "Google Alerts",
  "AlsoAsked",
  "Answer the Public",
  "YouTube comments",
  "LinkedIn",
  "X",
];

export const CONTENT_TYPES = ["Informational", "Consideration", "Transactional"] as const;
export const SOURCES = [
  "Social listening gap",
  "Competitor gap",
  "Keyword research",
  "AI answers",
] as const;
export const GAP_TYPES = ["Untapped", "Dominated", "Defend", "Contest"] as const;
export const FORMATS = [
  "Long-form blog",
  "Listicle",
  "Comparison article",
  "Explainer",
  "How-to",
  "Case study",
  "Point of view",
] as const;
export const PRIORITIES = ["Quick win", "Long-term"] as const;
export const STATUSES = ["Idea", "In progress", "Drafted", "Published"] as const;

/** SOP-002: topics scoring 10 and above go into the next content sprint. */
export const SHORTLIST_SCORE = 10;

export type LogEntry = {
  id: number;
  loggedOn: string; // YYYY-MM-DD
  platform: string;
  source: string;
  topic: string;
  type: LogType;
  angle: string;
  volume: number | null;
  pain: number | null;
  coverage: number | null;
  coveredBy: string[];
  calendarId: number | null;
};

export type CalendarItem = {
  id: number;
  logId: number | null;
  headline: string;
  contentType: (typeof CONTENT_TYPES)[number];
  source: (typeof SOURCES)[number];
  gapType: (typeof GAP_TYPES)[number] | null;
  gapScore: number | null;
  focusKeyword: string;
  feedsInto: string;
  format: (typeof FORMATS)[number];
  priority: (typeof PRIORITIES)[number];
  sprint: string;
  publishOn: string | null;
  status: (typeof STATUSES)[number];
  angle: string;
  url: string;
  /** The topic cluster this piece belongs to, if any. */
  clusterId: number | null;
};

export function gapScore(e: Pick<LogEntry, "volume" | "pain" | "coverage">): number | null {
  if (e.volume === null || e.pain === null || e.coverage === null) return null;
  return e.volume + e.pain + e.coverage;
}

export function shortlist(log: LogEntry[]): LogEntry[] {
  return log
    .filter((e) => e.type === "Gap" && (gapScore(e) ?? 0) >= SHORTLIST_SCORE)
    .sort(
      (a, b) => (gapScore(b) ?? 0) - (gapScore(a) ?? 0) || b.loggedOn.localeCompare(a.loggedOn),
    );
}

function slugWords(url: string): Set<string> {
  try {
    const path = decodeURIComponent(new URL(url).pathname);
    return terms(path.replace(/[/_.-]+/g, " "));
  } catch {
    return new Set();
  }
}

/**
 * SOP-002 step 9: before a question counts as a gap, check it is not covered
 * already. Matches the topic against the site's pages (by address) and the
 * searches it already ranks for.
 */
export function findCovered(
  topic: string,
  pages: string[],
  queries: Array<{ query: string; position: number }> = [],
  limit = 3,
): string[] {
  const want = terms(topic);
  if (!want.size) return [];
  const needed = want.size <= 2 ? want.size : Math.max(2, Math.ceil(want.size * 0.6));
  const hits: Array<{ text: string; score: number }> = [];
  for (const url of pages) {
    const have = slugWords(url);
    let shared = 0;
    for (const w of want) if (have.has(w)) shared += 1;
    if (shared >= needed) hits.push({ text: url, score: shared / want.size + 0.01 });
  }
  for (const q of queries) {
    const score = overlap(topic, q.query);
    if (score >= 0.75 && terms(q.query).size >= Math.min(2, want.size)) {
      hits.push({
        text: `You rank for "${q.query}" (position ${q.position.toFixed(1)})`,
        score,
      });
    }
  }
  return hits
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((h) => h.text);
}

/** Pulls page addresses out of a sitemap or sitemap index. */
export function sitemapLocs(xml: string): { pages: string[]; sitemaps: string[] } {
  const locs = [
    ...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)\s*(?:\]\]>)?\s*<\/loc>/gi),
  ].map((m) => m[1]!.replace(/&amp;/g, "&"));
  const isIndex = /<sitemapindex[\s>]/i.test(xml);
  return isIndex ? { pages: [], sitemaps: locs } : { pages: locs, sitemaps: [] };
}

/** Focus keywords used by more than one calendar item (one keyphrase per page). */
export function duplicateKeywords(items: CalendarItem[]): Set<string> {
  const seen = new Map<string, number>();
  for (const i of items) {
    const k = i.focusKeyword.trim().toLowerCase();
    if (k) seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  return new Set([...seen].filter(([, n]) => n > 1).map(([k]) => k));
}

export const CALENDAR_COLUMNS = [
  "Working Headline",
  "Content Type",
  "Source",
  "Gap Type",
  "Gap Score",
  "Focus Keyword",
  "Feeds Into",
  "Format",
  "Priority Bucket",
  "Sprint / Publish Date",
  "Status",
  "Angle",
  "Published URL",
];

export function calendarRows(items: CalendarItem[]): Array<Array<string | number>> {
  return items.map((i) => [
    i.headline,
    i.contentType,
    i.source,
    i.gapType ?? "",
    i.gapScore ?? "",
    i.focusKeyword,
    i.feedsInto,
    i.format,
    i.priority,
    [i.sprint, i.publishOn].filter(Boolean).join(" · "),
    i.status,
    i.angle,
    i.url,
  ]);
}

// ---------- cleaning untrusted input ----------

const str = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
const pick = <T extends readonly string[]>(list: T, v: unknown, fallback: T[number]): T[number] =>
  (list as readonly string[]).includes(v as string) ? (v as T[number]) : fallback;
const score = (v: unknown): number | null => {
  const n = Number(v);
  return v !== null && v !== "" && Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
};
const isoDate = (v: unknown): string | null =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null;
const httpUrl = (v: unknown): string => {
  const s = str(v, 2048);
  if (!s) return "";
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : "";
  } catch {
    return "";
  }
};

export type LogInput = Omit<LogEntry, "id" | "coveredBy" | "calendarId">;

export function cleanLogInput(input: unknown, today: string): LogInput | null {
  const d = (input ?? {}) as Record<string, unknown>;
  const topic = str(d["topic"], 300);
  if (!topic) return null;
  const type = pick(LOG_TYPES, d["type"], "Gap");
  const scored = type === "Gap";
  return {
    loggedOn: isoDate(d["loggedOn"]) ?? today,
    platform: str(d["platform"], 60),
    source: str(d["source"], 2048),
    topic,
    type,
    angle: str(d["angle"], 500),
    volume: scored ? score(d["volume"]) : null,
    pain: scored ? score(d["pain"]) : null,
    coverage: scored ? score(d["coverage"]) : null,
  };
}

export type CalendarInput = Omit<CalendarItem, "id">;

export function cleanCalendarInput(input: unknown): CalendarInput | null {
  const d = (input ?? {}) as Record<string, unknown>;
  const headline = str(d["headline"], 300);
  if (!headline) return null;
  const gs = Number(d["gapScore"]);
  const logId = Number(d["logId"]);
  const clusterId = Number(d["clusterId"]);
  return {
    logId: Number.isSafeInteger(logId) && logId > 0 ? logId : null,
    headline,
    contentType: pick(CONTENT_TYPES, d["contentType"], "Informational"),
    source: pick(SOURCES, d["source"], "Social listening gap"),
    gapType: d["gapType"] ? pick(GAP_TYPES, d["gapType"], "Untapped") : null,
    gapScore:
      d["gapScore"] !== null && d["gapScore"] !== "" && Number.isInteger(gs) && gs >= 3 && gs <= 15
        ? gs
        : null,
    focusKeyword: str(d["focusKeyword"], 200).toLowerCase(),
    feedsInto: str(d["feedsInto"], 200),
    format: pick(FORMATS, d["format"], "Long-form blog"),
    priority: pick(PRIORITIES, d["priority"], "Long-term"),
    sprint: str(d["sprint"], 40),
    publishOn: isoDate(d["publishOn"]),
    status: pick(STATUSES, d["status"], "Idea"),
    angle: str(d["angle"], 500),
    url: httpUrl(d["url"]),
    clusterId: Number.isSafeInteger(clusterId) && clusterId > 0 ? clusterId : null,
  };
}
