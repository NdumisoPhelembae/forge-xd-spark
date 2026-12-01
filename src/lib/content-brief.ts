// Content brief for one search, built from the pages that rank for it now:
// what they all cover, what only some cover, the questions people also ask,
// a length to aim for, and the ForgeXD Content Production rules to write to.
// Pure: the server fetches the pages and reads them with readPage.
import { guessIntent, type Intent } from "./matrix";
import { words } from "./seo-insights";
import type { SerpFeatures } from "./serp-features";

export type RankingPage = {
  rank: number;
  url: string;
  domain: string;
  title: string;
  /** H2 and H3 headings, in order. */
  headings: string[];
  wordCount: number;
};

export type ContentBrief = {
  keyword: string;
  intent: Intent;
  country: string;
  createdOn: string;
  /** Your page that already ranks for it, if any: update it instead of writing a new one. */
  yourPage: { url: string; position: number | null } | null;
  wordTarget: { min: number; typical: number };
  /** Topics most ranking pages cover. */
  mustCover: string[];
  /** Topics only one ranking page covers: room to go deeper than the rest. */
  fewCover: string[];
  /** People also ask questions none of the top pages answers in a heading. */
  unanswered: string[];
  questions: string[];
  aiOverview: { shown: boolean; cited: string[] };
  pages: Array<Pick<RankingPage, "rank" | "url" | "domain" | "title" | "wordCount" | "headings">>;
  links: Array<{ from: string; title: string }>;
  rules: string[];
};

const decode = (t: string) =>
  t
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;|&rsquo;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, " ")
    .trim();

/** Headings and main text length of a page's HTML (server side, no DOM). */
export function readPage(html: string): { title: string; headings: string[]; wordCount: number } {
  const clean = html
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(nav|footer|header|aside|form)\b[\s\S]*?<\/\1>/gi, " ");
  const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").slice(0, 200);
  const headings = [...clean.matchAll(/<h([23])\b[^>]*>([\s\S]*?)<\/h\1>/gi)]
    .map((m) => decode(m[2] ?? ""))
    .filter((h) => h.length >= 3 && h.length <= 140)
    .slice(0, 40);
  const body = /<(main|article)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(clean)?.[2] ?? clean;
  const text = decode(body);
  return { title, headings, wordCount: text ? text.split(" ").length : 0 };
}

/** A heading as a topic key: its meaningful words, sorted. */
const topicKey = (h: string) =>
  words(h.replace(/^\d+[.)]\s*/, ""))
    .filter((w) => w.length > 2)
    .sort()
    .join(" ");

function overlap(a: string, b: string): number {
  const x = new Set(a.split(" "));
  const y = b.split(" ");
  if (!x.size || !y.length) return 0;
  return y.filter((w) => x.has(w)).length / Math.max(x.size, y.length);
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : 0;
};

/** The rules every ForgeXD article is written to (Content Production SOP and SEO Checklist). */
export const WRITING_RULES = [
  "Use the keyphrase in the first two sentences, the SEO title (near the start, under 60 characters), the meta description (120 to 156 characters), the slug and one image alt text.",
  "Put the keyphrase or a close synonym in 30% to 75% of the H2 and H3 headings.",
  "Keep keyphrase density between 0.5% and 3%, spread across the page.",
  "Answer the search in the first 150 words, then go deeper.",
  "Sentences: no more than a quarter over 20 words. Passive voice under 10%. Paragraphs under 150 words.",
  "A subheading at least every 300 words, and only one H1.",
  "Add 2 to 5 internal links with descriptive anchors, and at least 2 images.",
  "Never use the keyphrase as the anchor of a link to another site.",
  "No hyphens or em dashes as punctuation, and no AI lingo.",
];

export function buildBrief(input: {
  keyword: string;
  country: string;
  pages: RankingPage[];
  features: SerpFeatures | null;
  yourPage: ContentBrief["yourPage"];
  links: ContentBrief["links"];
  now?: Date;
}): ContentBrief {
  const pages = input.pages.filter((p) => p.wordCount > 0);
  // Topics: group similar headings across pages, count how many pages cover each.
  const topics: Array<{ key: string; label: string; pages: Set<number> }> = [];
  pages.forEach((p, i) => {
    for (const h of p.headings) {
      const key = topicKey(h);
      if (!key) continue;
      const found = topics.find((t) => t.key === key || overlap(t.key, key) >= 0.6);
      if (found) found.pages.add(i);
      else topics.push({ key, label: h, pages: new Set([i]) });
    }
  });
  const need = Math.max(2, Math.ceil(pages.length / 2));
  const mustCover = topics
    .filter((t) => t.pages.size >= need)
    .sort((a, b) => b.pages.size - a.pages.size)
    .slice(0, 15)
    .map((t) => t.label);
  const fewCover = topics
    .filter((t) => t.pages.size === 1)
    .slice(0, 12)
    .map((t) => t.label);
  const questions = input.features?.questions ?? [];
  const covered = topics.map((t) => t.key);
  const unanswered = questions.filter((q) => {
    const k = topicKey(q);
    return !covered.some((c) => overlap(c, k) >= 0.67);
  });
  const counts = pages.map((p) => p.wordCount).filter((n) => n >= 150);
  const typical = Math.round(median(counts) / 50) * 50;
  return {
    keyword: input.keyword,
    intent: guessIntent(input.keyword),
    country: input.country,
    createdOn: (input.now ?? new Date()).toISOString().slice(0, 10),
    yourPage: input.yourPage,
    wordTarget: {
      min: Math.max(800, Math.round((typical * 0.8) / 50) * 50),
      typical: Math.max(800, typical),
    },
    mustCover,
    fewCover,
    unanswered,
    questions,
    aiOverview: {
      shown: Boolean(input.features?.aiOverview),
      cited: input.features?.aiCited ?? [],
    },
    pages: pages.map((p) => ({
      rank: p.rank,
      url: p.url,
      domain: p.domain,
      title: p.title,
      wordCount: p.wordCount,
      headings: p.headings.slice(0, 12),
    })),
    links: input.links,
    rules: WRITING_RULES,
  };
}

/** The brief as Markdown, for copying into a doc or an assistant. */
export function briefMarkdown(b: ContentBrief): string {
  const list = (xs: string[]) => xs.map((x) => `- ${x}`).join("\n");
  const parts = [
    `# Content brief: ${b.keyword}`,
    `Search intent: ${b.intent}. Market: ${b.country}. Built ${b.createdOn} from the pages ranking now.`,
    b.yourPage
      ? `Your page already ranks${b.yourPage.position ? ` at ${b.yourPage.position}` : ""}: ${b.yourPage.url}. Update it rather than writing a new page (one keyphrase per page).`
      : "No page of yours ranks for this yet: write a new page for it.",
    `## Length\nAim for about ${b.wordTarget.typical.toLocaleString("en-GB")} words, at least ${b.wordTarget.min.toLocaleString("en-GB")}.`,
    b.mustCover.length ? `## Cover what the ranking pages all cover\n${list(b.mustCover)}` : "",
    b.unanswered.length
      ? `## Answer what they leave out (People also ask)\n${list(b.unanswered)}`
      : "",
    b.fewCover.length ? `## Angles only one page covers\n${list(b.fewCover)}` : "",
    b.questions.length ? `## Questions people also ask\n${list(b.questions)}` : "",
    b.aiOverview.shown
      ? `## AI Overview\nGoogle shows an AI Overview for this search${b.aiOverview.cited.length ? `, citing ${b.aiOverview.cited.slice(0, 5).join(", ")}` : ""}. Answer the question plainly in the first 150 words, with specific figures, so it can be cited.`
      : "",
    b.links.length
      ? `## Internal links to add to this page\n${list(b.links.map((l) => `From ${l.title || l.from} (${l.from})`))}`
      : "",
    `## Write to these rules\n${list(b.rules)}`,
    `## Pages ranking now\n${list(b.pages.map((p) => `${p.rank}. ${p.title || p.domain} (${p.wordCount.toLocaleString("en-GB")} words) ${p.url}`))}`,
  ];
  return parts.filter(Boolean).join("\n\n");
}
