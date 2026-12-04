// Social listening (Ndumiso, 4 December 2026): SOP-002 automated. Monday's
// brand and competitor check and Wednesday's audience question harvest search
// the open web (news, blogs and forums) every week and log what they find;
// Friday's scoring gets suggested scores; reviews from Google, Trustpilot,
// Tripadvisor, the App Store and Google Play show reputation and competitors'
// pain points. Pro and above. Pure, safe on client and server.
import type { PlanId } from "./plans";

export function listeningAvailable(plan: PlanId): boolean {
  return plan === "pro" || plan === "agency" || plan === "enterprise";
}

/** Core topics searched for questions each week (SOP-002: 3 to 5). */
export const MAX_TOPICS = 5;
/** Competitors whose mentions are tracked (the Competitors tab's list). */
export const MAX_COMPETITORS = 3;

export type Tone = "positive" | "negative" | "neutral";
export type MentionKind = "brand" | "competitor" | "question";

export type Mention = {
  url: string;
  domain: string;
  title: string;
  snippet: string;
  pageType: string;
  tone: Tone | null;
  /** Emotions above the threshold, strongest first. */
  emotions: string[];
  published: string | null;
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** The strongest of a set of scores, when it clears the threshold. */
function strongest(scores: Obj, threshold: number): string[] {
  return Object.entries(scores)
    .map(([k, v]) => [k, num(v)] as const)
    .filter(([, v]) => v >= threshold)
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k);
}

/** Items of a Content Analysis search result. */
export function parseMentions(result: unknown): Mention[] {
  return arr(obj(result)["items"])
    .map((i) => {
      const x = obj(i);
      const c = obj(x["content_info"]);
      const tone = strongest(obj(c["connotation_types"]), 0.4)[0];
      return {
        url: str(x["url"], 1000),
        domain: str(x["domain"], 200).replace(/^www\./, ""),
        title: str(c["title"], 300).trim(),
        snippet: str(c["snippet"], 500).trim(),
        pageType: str(arr(x["page_types"])[0], 40),
        tone: (tone === "positive" || tone === "negative" || tone === "neutral"
          ? tone
          : null) as Tone | null,
        emotions: strongest(obj(c["sentiment_connotations"]), 0.4).slice(0, 3),
        published: str(c["date_published"], 10) || null,
      };
    })
    .filter((m) => m.url);
}

/** Only what appeared since `since` (YYYY-MM-DD); undated pages are kept once. */
export function since(list: Mention[], from: string): Mention[] {
  return list.filter((m) => !m.published || m.published >= from);
}

/** A forum page title that reads as a question. */
export function isQuestion(title: string): boolean {
  const t = title.trim();
  return (
    /\?\s*$/.test(t) ||
    /^(what|how|why|which|who|where|when|is|are|can|should|does|do|will|would|could|has|have|any|anyone)\b/i.test(
      t,
    )
  );
}

export type ToneSplit = {
  positive: number;
  negative: number;
  neutral: number;
  emotions: Record<string, number>;
};

/** The monthly tone overview from the sentiment analysis endpoint. */
export function parseToneSplit(result: unknown): ToneSplit | null {
  const r = obj(result);
  const pos = obj(r["positive_connotation_distribution"]);
  if (!Object.keys(pos).length) return null;
  const emo = obj(r["sentiment_connotation_distribution"]);
  return {
    positive: num(obj(pos["positive"])["total_count"]),
    negative: num(obj(pos["negative"])["total_count"]),
    neutral: num(obj(pos["neutral"])["total_count"]),
    emotions: Object.fromEntries(
      Object.entries(emo).map(([k, v]) => [k, num(obj(v)["total_count"])]),
    ),
  };
}

// ---------- reviews ----------

export type ReviewSource = "google" | "trustpilot" | "tripadvisor" | "app_store" | "google_play";

export const REVIEW_SOURCES: ReviewSource[] = [
  "google",
  "trustpilot",
  "tripadvisor",
  "app_store",
  "google_play",
];

export const SOURCE_NAME: Record<ReviewSource, string> = {
  google: "Google",
  trustpilot: "Trustpilot",
  tripadvisor: "Tripadvisor",
  app_store: "App Store",
  google_play: "Google Play",
};

/** What identifies the business on each source, in plain words for the form. */
export const SOURCE_HINT: Record<ReviewSource, string> = {
  google: "Business name and town, as you would search it on Google Maps",
  trustpilot: "Website address, for example example.com",
  tripadvisor: "The Tripadvisor page address, or the part after tripadvisor.com/",
  app_store: "The app's App Store ID, the number after id in its address",
  google_play: "The app's Google Play ID, for example com.example.app",
};

/** Reviews read per check: newest first, billed per block, so one block each. */
export const REVIEW_DEPTH: Record<ReviewSource, number> = {
  google: 50,
  trustpilot: 40,
  tripadvisor: 50,
  app_store: 50,
  google_play: 150,
};

/** Cleans what was typed into the value the source expects, or null when it cannot work. */
export function cleanProfile(source: ReviewSource, raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (source === "trustpilot") {
    const d = v
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^(www\.)?trustpilot\.com\/review\//, "")
      .replace(/^www\./, "")
      .split(/[/?#]/)[0]!;
    return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d) ? d : null;
  }
  if (source === "tripadvisor") {
    const p = v.replace(/^https?:\/\/(www\.)?tripadvisor\.[a-z.]+\//i, "").replace(/^\//, "");
    return /^[A-Za-z_]+-g\d+/.test(p) ? p.split(/[?#]/)[0]! : null;
  }
  if (source === "app_store") {
    const m = /id(\d{6,})/.exec(v) ?? /^(\d{6,})$/.exec(v);
    return m ? m[1]! : null;
  }
  if (source === "google_play") {
    const m = /[?&]id=([\w.]+)/.exec(v) ?? /^([a-zA-Z][\w]*(\.[\w]+)+)$/.exec(v);
    return m ? m[1]! : null;
  }
  return v.slice(0, 200);
}

export type Review = {
  id: string;
  rating: number | null;
  text: string;
  answered: boolean;
  published: string | null;
  author: string;
};

export type ReviewSummary = {
  title: string;
  rating: number | null;
  count: number | null;
};

/** Reviews and the business's totals from a task result of any source. */
export function parseReviews(result: unknown): { summary: ReviewSummary; reviews: Review[] } {
  const r = obj(result);
  const rating = obj(r["rating"]);
  const reviews = arr(r["items"])
    .map((i, n) => {
      const x = obj(i);
      const text = [str(x["title"], 200), str(x["review_text"] ?? x["text"], 2000)]
        .filter(Boolean)
        .join(". ")
        .trim();
      const answered =
        Boolean(str(x["owner_answer"], 10)) ||
        arr(x["responses"]).length > 0 ||
        Boolean(obj(x["developer_answer"])["text"]) ||
        Boolean(str(x["developer_answer"], 10));
      const value = obj(x["rating"])["value"];
      return {
        id: str(x["review_id"] ?? x["id"], 120) || `${n}:${text.slice(0, 40)}`,
        rating: typeof value === "number" ? value : null,
        text,
        answered,
        published: str(x["timestamp"] ?? x["date_of_visit"], 10) || null,
        author: str(x["profile_name"] ?? obj(x["user_profile"])["name"], 120),
      };
    })
    .filter((x) => x.text || x.rating !== null);
  return {
    summary: {
      title: str(r["title"], 200),
      rating: typeof rating["value"] === "number" ? (rating["value"] as number) : null,
      count:
        typeof r["reviews_count"] === "number"
          ? (r["reviews_count"] as number)
          : typeof rating["votes_count"] === "number"
            ? (rating["votes_count"] as number)
            : null,
    },
    reviews,
  };
}

/** Low ratings: the reviews that show a pain point. */
export function isLow(r: Review): boolean {
  return r.rating !== null && r.rating <= 2;
}

// ---------- Friday scoring help ----------

const STOP = new Set(
  "a an the and or of to in on for with is are was be how what why which who when where do does can should i my you your it this that best vs from at by about".split(
    " ",
  ),
);

export function themeWords(text: string): string[] {
  return [
    ...new Set(
      text
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length > 2 && !STOP.has(w)),
    ),
  ];
}

/**
 * Audience pain, 1 to 5, from how many questions in the last 30 days share
 * most of this question's words (SOP-002: frequency across platforms).
 */
export function suggestPain(question: string, recent: string[]): number {
  const words = themeWords(question);
  if (!words.length) return 1;
  const similar = recent.filter((r) => {
    const w = new Set(themeWords(r));
    const shared = words.filter((x) => w.has(x)).length;
    return shared >= Math.max(2, Math.ceil(words.length / 2));
  }).length;
  return similar >= 8 ? 5 : similar >= 5 ? 4 : similar >= 3 ? 3 : similar >= 2 ? 2 : 1;
}

/**
 * Search volume potential, 1 to 5, from the site's own impressions on
 * searches sharing most of the words (free, from Search Console).
 */
export function suggestVolume(
  question: string,
  searches: Array<{ query: string; impressions: number }>,
): number {
  const words = themeWords(question);
  if (!words.length) return 1;
  const total = searches
    .filter((s) => {
      const w = new Set(themeWords(s.query));
      return words.filter((x) => w.has(x)).length >= Math.max(2, Math.ceil(words.length / 2));
    })
    .reduce((n, s) => n + s.impressions, 0);
  return total >= 5000 ? 5 : total >= 1000 ? 4 : total >= 300 ? 3 : total >= 50 ? 2 : 1;
}
