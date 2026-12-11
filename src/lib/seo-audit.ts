// "info" results are shown to the user but never counted in the score:
// blank optional fields, plain text without markup, and informational counts.
export type AuditStatus = "pass" | "warning" | "fail" | "info";
export type AuditCategory =
  "Keyphrase" | "Readability" | "Structure" | "Content Quality" | "Images" | "Social Sharing";
export type ContentType = "standard" | "cornerstone" | "product";

export type AuditCheck = {
  id: string;
  category: AuditCategory;
  title: string;
  status: AuditStatus;
  message: string;
  priority: number;
  // How much the check matters to the score, 1 (minor) to 9 (critical).
  weight: number;
  // The wordings the keyphrase matcher found for this check, as written, so the
  // user can see what counted.
  matched?: string[];
  // Shown at the top of the fix list whatever its weight (content too short).
  first?: boolean;
};

export type AuditInput = {
  content: string;
  keyphrase: string;
  contentType: ContentType;
  seoTitle: string;
  metaDescription: string;
  slug: string;
  html: boolean;
  pageUrl?: string | undefined;
  // Result of the server loading the page's og:image (URL audits only).
  ogImageCheck?: OgImageCheck | undefined;
};

export type OgImageCheck = {
  url: string;
  ok: boolean;
  status?: number | undefined;
  contentType?: string | undefined;
  error?: string | undefined;
};

export type HeadingOutlineItem = { level: number; text: string; skipped: boolean };

// What a page shows when it is shared, for the preview cards.
export type SocialPreview = {
  title: string;
  description: string;
  image: string;
  url: string;
  siteName: string;
  twitterCard: string;
};

export type AuditResult = {
  score: number;
  band: string;
  // Under MIN_SCORABLE_WORDS the score is capped and labelled as unreliable.
  tooShort?: boolean;
  summary: { pass: number; warning: number; fail: number; info: number };
  checks: AuditCheck[];
  wordCount: number;
  outline: HeadingOutlineItem[];
  social: SocialPreview | null;
};

// Below this many words a score means little: one keyphrase mention in 16 words
// reads as 6% density. The score is capped and content length comes first.
export const MIN_SCORABLE_WORDS = 150;
export const TOO_SHORT_SCORE_CAP = 39;
export const TOO_SHORT_BAND = "Too short to score reliably";

const MIN_WORDS: Record<ContentType, number> = {
  standard: 500,
  cornerstone: 900,
  product: 200,
};
// Best length per content type. Between the minimum and this target the check
// is a warning; at or above it, a pass.
const TARGET_WORDS: Record<ContentType, number> = {
  standard: 500,
  cornerstone: 1500,
  product: 200,
};

const ROBOTIC_PHRASES = [
  "leverage",
  "delve",
  "seamlessly",
  "robust",
  "cutting edge",
  "cutting-edge",
  "game changer",
  "game-changing",
  "in today's fast-paced",
  "unlock the power",
  "in conclusion",
  "revolutionize",
  "revolutionary",
  "navigate the landscape",
  "harness",
  "synergy",
  "furthermore",
  "moreover",
];
// Furthermore and moreover are flagged above as overused, so they are not
// rewarded as transition words below.
const TRANSITIONS = [
  "additionally",
  "after",
  "afterward",
  "afterwards",
  "again",
  "also",
  "although",
  "as a result",
  "as a consequence",
  "at first",
  "at the same time",
  "because",
  "before",
  "besides",
  "but",
  "consequently",
  "conversely",
  "earlier",
  "eventually",
  "finally",
  "first",
  "firstly",
  "for example",
  "for instance",
  "hence",
  "however",
  "in addition",
  "in contrast",
  "in fact",
  "in other words",
  "in particular",
  "instead",
  "later",
  "likewise",
  "meanwhile",
  "more importantly",
  "nevertheless",
  "next",
  "nonetheless",
  "on the contrary",
  "on the other hand",
  "once",
  "otherwise",
  "overall",
  "secondly",
  "similarly",
  "specifically",
  "still",
  "subsequently",
  "then",
  "therefore",
  "thirdly",
  "thus",
  "to begin with",
  "to conclude",
  "ultimately",
  "when",
  "while",
  "yet",
  "since",
  "so",
];
const FINANCIAL_TERMS =
  /\b(trading|forex|crypto(?:currency)?|investment|investing|financial advice|stock market|shares|securities|capital markets)\b/i;
const RISK_TERMS =
  /\b(?:not financial advice|not investment advice|not financial or investment advice|does not constitute (?:financial or investment|financial|investment) advice|at your own risk|risk warning|risk disclaimer|risk disclosure|past performance|you could lose|may lose|capital at risk|not a recommendation|high level of risk|educational purposes only|may not be suitable for all investors)\b/i;

// Weight of each check in the score (1 minor to 9 critical). Modelled on the
// relative weights Yoast and Rank Math give the same checks.
const WEIGHTS: Record<string, number> = {
  "keyphrase-first": 8,
  "seo-title-phrase": 9,
  "seo-title-length": 6,
  "meta-phrase": 6,
  "meta-length": 6,
  "meta-tag-live": 6,
  "slug-phrase": 5,
  "keyphrase-density": 8,
  "keyphrase-spread": 4,
  "keyphrase-headings": 5,
  "long-sentences": 4,
  "passive-voice": 3,
  "paragraph-length": 4,
  "repeated-openings": 2,
  transitions: 3,
  "single-h1": 8,
  "section-length": 4,
  "word-count": 7,
  "heading-order": 4,
  "h1-length": 2,
  "generic-anchors": 3,
  "og-title": 3,
  "og-description": 3,
  "og-image": 4,
  "og-image-loads": 4,
  "og-url": 2,
  "twitter-card": 2,
  "dash-punctuation": 2,
  "robotic-phrases": 2,
  "risk-disclaimer": 6,
  "internal-links": 5,
  "outbound-links": 0,
  "outbound-anchor": 4,
  "image-count": 3,
  "image-alt": 6,
  "image-keyphrase-alt": 2,
  "image-vague-alt": 3,
};

// Google truncates titles by pixel width (about 600px on desktop), not by
// character count. Widths are Arial advance widths (units per 1000) at the
// 20px size Google uses for result titles. Deterministic, so it gives the same
// answer in the browser, on the server and in tests.
const ARIAL_WIDTHS: Record<string, number> = {
  a: 556,
  b: 556,
  c: 500,
  d: 556,
  e: 556,
  f: 278,
  g: 556,
  h: 556,
  i: 222,
  j: 222,
  k: 500,
  l: 222,
  m: 833,
  n: 556,
  o: 556,
  p: 556,
  q: 556,
  r: 333,
  s: 500,
  t: 278,
  u: 556,
  v: 500,
  w: 722,
  x: 500,
  y: 500,
  z: 500,
  A: 667,
  B: 667,
  C: 722,
  D: 722,
  E: 667,
  F: 611,
  G: 778,
  H: 722,
  I: 278,
  J: 500,
  K: 667,
  L: 556,
  M: 833,
  N: 722,
  O: 778,
  P: 667,
  Q: 778,
  R: 722,
  S: 667,
  T: 611,
  U: 722,
  V: 667,
  W: 944,
  X: 667,
  Y: 667,
  Z: 611,
  " ": 278,
  ".": 278,
  ",": 278,
  ":": 278,
  ";": 278,
  "!": 278,
  "?": 556,
  "'": 191,
  "’": 222,
  '"': 355,
  "-": 333,
  "|": 260,
  "(": 333,
  ")": 333,
  "&": 667,
  "/": 278,
  "%": 889,
  "+": 584,
  "@": 1015,
};
export const TITLE_MIN_PX = 400;
export const TITLE_MAX_PX = 600;

export function titlePixelWidth(title: string) {
  let units = 0;
  for (const char of title) units += ARIAL_WIDTHS[char] ?? 556;
  return Math.round((units / 1000) * 20);
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Small words that do not carry the topic. Matching ignores them, as Yoast does,
// so "SEO audit for small business" matches "small business SEO audit".
const FUNCTION_WORDS = new Set([
  "a",
  "an",
  "the",
  "of",
  "for",
  "to",
  "in",
  "on",
  "and",
  "or",
  "with",
  "by",
  "at",
  "from",
  "is",
  "are",
  "be",
  "how",
  "what",
  "your",
  "you",
  "my",
  "our",
  "it",
  "its",
  "as",
  "do",
  "does",
]);

// ---------- the keyphrase matcher ----------
//
// One matcher for every keyphrase check (opening, title, meta description, slug,
// use across the page, spread, subheadings, image alt text and link anchors), so
// a report can never say the keyphrase is in the opening but appears 0 times.
//
// A match is a run of words, inside one sentence, that holds every main word of
// the keyphrase in any order, singular or plural, with at most two extra words
// in between, and never across a comma. "plumber Durban" matches "plumber in
// Durban", "Durban plumbers" and "Durban's plumber", but not "a plumber who
// travels all over Durban" or "plumber, Durban".

export type KeyphraseMatch = { text: string; start: number; end: number };

// A comma, like the end of a sentence, ends a match, so a list such as
// "technical SEO, search strategy, content" never counts as "SEO content strategy".
const WORD_OR_BREAK = /([\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*)|([.!?;:,](?=\s|$)|\n)/gu;

// Folds plurals and possessives so "plumbers" and "plumber's" match "plumber".
export function wordKey(word: string) {
  const w = word
    .toLowerCase()
    .replace(/['’]s$/, "")
    .replace(/['’]/g, "");
  if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && /(?:ss|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !/(?:ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

type Token = { key: string; start: number; end: number; isBreak: boolean };

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  for (const match of text.matchAll(WORD_OR_BREAK)) {
    const start = match.index ?? 0;
    tokens.push({
      key: match[1] ? wordKey(match[1]) : "",
      start,
      end: start + match[0].length,
      isBreak: !match[1],
    });
  }
  return tokens;
}

function phraseWords(phrase: string) {
  return tokenize(phrase).filter((token) => !token.isBreak);
}

// The keyphrase's main words, as matching keys. A keyphrase made only of small
// words ("how to") keeps all of them.
function mainKeys(phrase: string) {
  const all = phraseWords(phrase);
  const main = all.filter(
    (token) => !FUNCTION_WORDS.has(phrase.slice(token.start, token.end).toLowerCase()),
  );
  return (main.length ? main : all).map((token) => token.key);
}

/** Every place the keyphrase appears in the text, in order, never overlapping. */
export function findKeyphrase(text: string, phrase: string): KeyphraseMatch[] {
  const keys = mainKeys(phrase);
  if (!keys.length || !text) return [];
  const needed = new Map<string, number>();
  for (const key of keys) needed.set(key, (needed.get(key) ?? 0) + 1);
  const maxSpan = Math.max(phraseWords(phrase).length, keys.length) + 2;
  const tokens = tokenize(text);
  const matches: KeyphraseMatch[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const first = tokens[i]!;
    if (first.isBreak || !needed.has(first.key)) continue;
    const remaining = new Map(needed);
    let left = keys.length;
    for (let j = i; j < tokens.length && j - i < maxSpan; j += 1) {
      const token = tokens[j]!;
      if (token.isBreak) break;
      const want = remaining.get(token.key) ?? 0;
      if (want > 0) {
        remaining.set(token.key, want - 1);
        left -= 1;
      }
      if (left === 0) {
        matches.push({
          text: text.slice(first.start, token.end),
          start: first.start,
          end: token.end,
        });
        i = j;
        break;
      }
    }
  }
  return matches;
}

/** The different wordings the matcher found, as written, most used first. */
export function matchedWordings(matches: KeyphraseMatch[], limit = 5) {
  const counts = new Map<string, { text: string; count: number }>();
  for (const match of matches) {
    const text = match.text.replace(/\s+/g, " ").trim();
    const key = text.toLowerCase();
    const entry = counts.get(key);
    if (entry) entry.count += 1;
    else counts.set(key, { text, count: 1 });
  }
  return Array.from(counts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

// Share of the keyphrase's main words that appear anywhere in the text, 0 to 1.
// Only used to give partial credit on a URL slug; it never counts as a match.
function keyphraseCoverage(text: string, phrase: string) {
  const keys = mainKeys(phrase);
  if (!keys.length) return 0;
  const present = new Set(
    tokenize(text)
      .filter((token) => !token.isBreak)
      .map((token) => token.key),
  );
  return keys.filter((key) => present.has(key)).length / keys.length;
}

function splitSentences(text: string) {
  const units: string[] = [];
  const blocks = text.replace(/\r\n?/g, "\n").split(/\n\s*\n+/);

  for (const block of blocks) {
    let currentLines: string[] = [];
    const flush = () => {
      const value = currentLines.join(" ").trim();
      if (value) units.push(value);
      currentLines = [];
    };

    for (const line of block
      .split("\n")
      .map((item) => item.trim())
      .filter(Boolean)) {
      if (isHeadingOrTableRow(line)) {
        flush();
      } else {
        currentLines.push(line.replace(/^[-*+]\s+/, ""));
      }
    }
    flush();
  }

  return units.flatMap((unit) => {
    const protectedText = unit
      .replace(/\b(e\.g|i\.e|mr|mrs|ms|dr|prof|vs|etc|fig|no)\./gi, "$1\uE000")
      .replace(/(\d)\.(\d)/g, "$1\uE001$2");
    return (protectedText.match(/[^.!?]+[.!?]+["'’”)}\]]*|[^.!?]+$/g) ?? [])
      .map((item) =>
        item
          .replace(/\uE000/g, ".")
          .replace(/\uE001/g, ".")
          .trim(),
      )
      .filter(Boolean);
  });
}

function isHeadingOrTableRow(line: string) {
  const value = line.replace(/^#{1,6}\s+/, "").trim();
  if (!value || /[\t|]/.test(value)) return true;
  if (/^step\s+\d+\b/i.test(value) && !/[.!?]["'’”)}\]]?$/.test(value)) return true;
  if (/[.!?]["'’”)}\]]?$/.test(value)) return false;

  const words = value.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];
  if (words.length > 14 || value.length > 140) return false;
  const titleCaseWords = words.filter((word) => /^[\p{Lu}\d]/u.test(word)).length;
  return value.endsWith(":") || (words.length > 0 && titleCaseWords / words.length >= 0.6);
}

function wordCount(text: string) {
  return text.trim().match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

// Where the article usually lives, most specific first (WordPress themes,
// page builders, then generic HTML5).
const CONTENT_SELECTORS = [
  ".entry-content",
  "[itemprop='articleBody']",
  ".post-content",
  ".article-content",
  ".article-body",
  ".post-body",
  ".content-body",
  "article",
  "main",
  "[role='main']",
  "#content",
];

// Page furniture that is not part of the content: menus, footers, sidebars,
// share buttons, author boxes, newsletter forms, comments and related posts.
const BOILERPLATE = [
  "header",
  "nav",
  "footer",
  "aside",
  "form",
  "[role='navigation']",
  "[role='banner']",
  "[role='contentinfo']",
  "[role='complementary']",
  "[class*='share']",
  "[class*='social']",
  "[class*='related']",
  "[class*='author']",
  "[class*='newsletter']",
  "[class*='subscribe']",
  "[class*='comment']",
  "[id*='comment']",
  "[class*='breadcrumb']",
  "[class*='sidebar']",
  "[class*='widget']",
  "[class*='cookie']",
  ".sharedaddy",
].join(", ");

const GENERIC_ANCHORS = new Set([
  "",
  "click here",
  "click",
  "here",
  "read more",
  "more",
  "learn more",
  "find out more",
  "see more",
  "continue reading",
  "this",
  "this link",
  "link",
  "this page",
  "this article",
  "this post",
  "go",
  "website",
]);

const FEATURED_IMAGE =
  ".featured-image img, .post-thumbnail img, img.wp-post-image, .page-header-image-single img";

// Share buttons are not real links to or from the content.
const SHARE_LINK =
  /(facebook\.com\/sharer|twitter\.com\/intent|x\.com\/intent|reddit\.com\/submit|telegram\.me\/share|t\.me\/share|whatsapp\.com\/send|wa\.me\/|pinterest\.com\/pin|linkedin\.com\/(sharing|shareArticle)|mailto:\?)/i;

function isFullPage(html: string, doc: Document) {
  return (
    /<(html|head|body)\b/i.test(html) ||
    !!doc.querySelector("header nav, body > header, body > footer")
  );
}

function pickContentRoot(doc: Document, fullPage: boolean): Element | null {
  if (!fullPage) return doc.body;
  for (const selector of CONTENT_SELECTORS) {
    for (const candidate of Array.from(doc.querySelectorAll(selector))) {
      const trial = candidate.cloneNode(true) as Element;
      trial.querySelectorAll(BOILERPLATE).forEach((item) => item.remove());
      if (wordCount(trial.textContent ?? "") >= 80) return candidate;
    }
  }
  return doc.body;
}

function safeText(html: string) {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  parsed
    .querySelectorAll("script, style, noscript, template, svg, iframe")
    .forEach((item) => item.remove());
  const fullPage = isFullPage(html, parsed);
  const source = pickContentRoot(parsed, fullPage) ?? parsed.body;
  // Featured images sit outside the article body in most themes but belong to it.
  const featured = fullPage
    ? Array.from(parsed.querySelectorAll(FEATURED_IMAGE))
        .filter((img) => !source?.contains(img))
        .slice(0, 1)
    : [];
  const root = (source?.cloneNode(true) as Element | undefined) ?? parsed.createElement("div");
  if (fullPage) root.querySelectorAll(BOILERPLATE).forEach((item) => item.remove());

  // Text view of the content, keeping paragraph breaks.
  const textRoot = root.cloneNode(true) as Element;
  textRoot.querySelectorAll("table").forEach((table) => {
    const rows = Array.from(table.querySelectorAll("tr"))
      .map((row) =>
        Array.from(row.querySelectorAll("th, td"))
          .map((cell) => cell.textContent?.trim() ?? "")
          .join("\t"),
      )
      .filter(Boolean);
    table.replaceWith(parsed.createTextNode(`\n\n${rows.join("\n")}\n\n`));
  });
  textRoot
    .querySelectorAll("br")
    .forEach((item) => item.replaceWith(parsed.createTextNode("\n\n")));
  textRoot
    .querySelectorAll(
      "address, article, blockquote, dd, div, dl, dt, footer, h1, h2, h3, h4, h5, h6, li, main, ol, p, section, ul",
    )
    .forEach((item) => {
      item.prepend(parsed.createTextNode("\n\n"));
      item.append(parsed.createTextNode("\n\n"));
    });
  const text =
    textRoot.textContent
      ?.replace(/\u00a0/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim() ?? "";
  return { document: parsed, root, featured, fullPage, text };
}

// Attributes kept when fetched content is loaded into the Paste box.
const KEPT_ATTRIBUTES = new Set(["href", "src", "alt", "rel", "title"]);
const KEPT_TAGS =
  "h1, h2, h3, h4, h5, h6, p, ul, ol, li, blockquote, pre, table, thead, tbody, tr, th, td, a, img, strong, em, b, i, code, figure, figcaption, br";

/**
 * The article from a fetched page as short, clean HTML: headings, paragraphs,
 * lists, links and images, without scripts, menus, footers or styling. Used for
 * "Edit the fetched content", so the Paste box never fills with page source.
 */
export function articleHtml(pageHtml: string): string {
  const { root, featured } = safeText(pageHtml);
  const container = root.ownerDocument.createElement("div");
  for (const img of featured) container.append(img.cloneNode(true));
  container.append(...Array.from(root.childNodes).map((node) => node.cloneNode(true)));
  // Unwrap every element that is not part of the writing (div, span, section).
  for (const element of Array.from(container.querySelectorAll("*")).reverse()) {
    if (!element.matches(KEPT_TAGS)) {
      element.replaceWith(...Array.from(element.childNodes));
      continue;
    }
    for (const attribute of Array.from(element.attributes)) {
      if (!KEPT_ATTRIBUTES.has(attribute.name)) element.removeAttribute(attribute.name);
    }
  }
  container.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6").forEach((element) => {
    if (!element.textContent?.trim() && !element.querySelector("img")) element.remove();
  });
  const lines: string[] = [];
  for (const node of Array.from(container.childNodes)) {
    if (node.nodeType === 1) {
      const element = node as Element;
      lines.push(element.outerHTML.replace(/\s+/g, " ").trim());
    } else {
      const text = node.textContent?.replace(/\s+/g, " ").trim();
      if (text) lines.push(`<p>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`);
    }
  }
  return lines
    .filter(Boolean)
    .join("\n\n")
    .replace(/<\/(li|tr)>\s*/g, (match) => `${match.trim()}\n`)
    .trim();
}

// Splits content into runs of text between headings, in document order, at any
// nesting depth (page builders wrap everything in divs).
const SECTION_BLOCKS = "h1, h2, h3, h4, h5, h6, p, li, blockquote, pre, dd, dt, td, th";
function sectionsOf(root: Element) {
  const result: string[] = [];
  let current: string[] = [];
  for (const block of Array.from(root.querySelectorAll(SECTION_BLOCKS))) {
    // Skip blocks nested in another counted block (a p inside an li).
    if (
      block.parentElement?.closest(SECTION_BLOCKS) &&
      root.contains(block.parentElement.closest(SECTION_BLOCKS))
    )
      continue;
    if (/^H[1-6]$/.test(block.tagName)) {
      if (current.length) result.push(current.join(" "));
      current = [];
    } else {
      current.push(block.textContent ?? "");
    }
  }
  if (current.length) result.push(current.join(" "));
  return result;
}

function addCheck(
  checks: AuditCheck[],
  id: string,
  category: AuditCategory,
  title: string,
  status: AuditStatus,
  message: string,
  priority: number,
  extra: Pick<AuditCheck, "matched" | "first"> = {},
) {
  const check: AuditCheck = { id, category, title, status, message, priority, weight: WEIGHTS[id] ?? 3 };
  if (extra.matched?.length) check.matched = extra.matched;
  if (extra.first) check.first = true;
  checks.push(check);
}

const wordings = (matches: KeyphraseMatch[]) => matchedWordings(matches).map((item) => item.text);

function statusForRange(value: number, min: number, max: number, wiggle: number) {
  if (value >= min && value <= max) return "pass" as const;
  if ((value >= min - wiggle && value < min) || (value > max && value <= max + wiggle))
    return "warning" as const;
  return "fail" as const;
}

export function analyzeContent(input: AuditInput): AuditResult {
  const html = input.html;
  const parsed = html ? safeText(input.content) : null;
  const text =
    parsed?.text ??
    input.content
      .replace(/<[^>]*>/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/\r\n?/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  const words = wordCount(text);
  const phrase = input.keyphrase.trim();
  const checks: AuditCheck[] = [];
  const paragraphs = html
    ? Array.from(parsed?.root.querySelectorAll("p") ?? [])
        .map((el) => el.textContent?.trim() ?? "")
        .filter(Boolean)
    : input.content
        .split(/\n\s*\n/)
        .map((item) => item.trim())
        .filter(Boolean);
  // Skip short labels (eyebrows, bylines, category tags) when finding the opening.
  const firstParagraph =
    paragraphs.find((paragraph) => wordCount(paragraph) >= 8) ??
    paragraphs[0] ??
    text.slice(0, 240);
  const headings = html
    ? Array.from(parsed?.root.querySelectorAll("h2, h3, h4, h5, h6") ?? [])
        .map((el) => el.textContent?.trim() ?? "")
        .filter(Boolean)
    : [];
  const pageH1 = parsed?.document.querySelector("h1");
  const contentHeadings = Array.from(parsed?.root.querySelectorAll("h1, h2, h3, h4, h5, h6") ?? []);
  // Many themes print the H1 in a page header outside the article body.
  const allHeadings = html
    ? pageH1 && !contentHeadings.some((heading) => heading.tagName === "H1")
      ? [pageH1, ...contentHeadings]
      : contentHeadings
    : [];
  const tooShort = words < MIN_SCORABLE_WORDS;
  const pageMatches = findKeyphrase(text, phrase);
  const occurrences = pageMatches.length;
  // Yoast's formula: keyphrase matches per 100 words.
  const density = words ? (occurrences * 100) / words : 0;

  const openingMatches = findKeyphrase(firstParagraph, phrase);
  const firstStatus = openingMatches.length ? "pass" : "fail";
  addCheck(
    checks,
    "keyphrase-first",
    "Keyphrase",
    "Keyphrase in the opening",
    firstStatus,
    firstStatus === "pass"
      ? `“${phrase}” appears in the opening paragraph.`
      : `Add “${phrase}” to the opening paragraph so readers and search engines see the topic immediately.`,
    1,
    { matched: wordings(openingMatches) },
  );

  if (input.seoTitle.trim()) {
    const title = input.seoTitle.trim();
    const titleMatches = findKeyphrase(title, phrase);
    const titleIndex = titleMatches[0]?.start ?? -1;
    const nearStart = titleIndex >= 0 && titleIndex <= Math.max(12, Math.floor(title.length * 0.3));
    addCheck(
      checks,
      "seo-title-phrase",
      "Keyphrase",
      "Keyphrase near the start of SEO title",
      nearStart ? "pass" : titleIndex >= 0 ? "warning" : "fail",
      titleIndex < 0
        ? `Add “${phrase}” to the SEO title.`
        : nearStart
          ? `The keyphrase appears near the beginning of your ${title.length}-character title.`
          : `Move “${phrase}” closer to the beginning of your title.`,
      2,
      { matched: wordings(titleMatches) },
    );
    const px = titlePixelWidth(title);
    const widthStatus = px > TITLE_MAX_PX ? "fail" : px < TITLE_MIN_PX ? "warning" : "pass";
    addCheck(
      checks,
      "seo-title-length",
      "Keyphrase",
      "SEO title width",
      widthStatus,
      widthStatus === "pass"
        ? `Your title is about ${px}px wide (${title.length} characters), inside Google's ${TITLE_MIN_PX} to ${TITLE_MAX_PX}px display width.`
        : widthStatus === "fail"
          ? `Your title is about ${px}px wide (${title.length} characters). Google cuts titles at around ${TITLE_MAX_PX}px, so shorten it or use narrower words.`
          : `Your title is about ${px}px wide (${title.length} characters). You have room to add a benefit or your brand name; aim for ${TITLE_MIN_PX} to ${TITLE_MAX_PX}px.`,
      3,
    );
  } else {
    addCheck(
      checks,
      "seo-title-phrase",
      "Keyphrase",
      "Keyphrase near the start of SEO title",
      "info",
      "Add an SEO title to check whether the keyphrase appears near its beginning.",
      2,
    );
    addCheck(
      checks,
      "seo-title-length",
      "Keyphrase",
      "SEO title width",
      "info",
      "Add an SEO title to check it fits Google's display width.",
      3,
    );
  }

  if (input.metaDescription.trim()) {
    const description = input.metaDescription.trim();
    const metaMatches = findKeyphrase(description, phrase);
    const hasPhrase = metaMatches.length > 0;
    addCheck(
      checks,
      "meta-phrase",
      "Keyphrase",
      "Keyphrase in meta description",
      hasPhrase ? "pass" : "fail",
      hasPhrase
        ? "Your meta description includes the keyphrase."
        : `Include “${phrase}” in your meta description.`,
      4,
      { matched: wordings(metaMatches) },
    );
    const lengthStatus = statusForRange(description.length, 120, 156, 10);
    addCheck(
      checks,
      "meta-length",
      "Keyphrase",
      "Meta description length",
      lengthStatus,
      `${description.length} characters. Aim for 120 to 156 characters.`,
      5,
    );
  } else {
    addCheck(
      checks,
      "meta-phrase",
      "Keyphrase",
      "Keyphrase in meta description",
      "info",
      "Add a meta description to check for the keyphrase.",
      4,
    );
    addCheck(
      checks,
      "meta-length",
      "Keyphrase",
      "Meta description length",
      "info",
      "Add a meta description to check its 120 to 156 character length.",
      5,
    );
  }

  // A fetched page with no meta description tag: Google writes its own snippet.
  if (parsed?.fullPage) {
    const liveMeta = parsed.document
      .querySelector('meta[name="description" i]')
      ?.getAttribute("content")
      ?.trim();
    addCheck(
      checks,
      "meta-tag-live",
      "Keyphrase",
      "Meta description tag on the page",
      liveMeta ? "pass" : "fail",
      liveMeta
        ? "The page has a meta description tag."
        : "The page has no meta description tag, so Google writes its own snippet. Set one in your SEO plugin.",
      5,
    );
  }

  if (input.slug.trim()) {
    const slug = (input.slug.replace(/^https?:\/\/[^/]+\//, "").split("?")[0] ?? input.slug)
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
    const slugMatches = findKeyphrase(slug, phrase);
    const slugCoverage = slugMatches.length ? 1 : keyphraseCoverage(slug, phrase);
    addCheck(
      checks,
      "slug-phrase",
      "Keyphrase",
      "Keyphrase in URL slug",
      slugMatches.length ? "pass" : slugCoverage >= 0.5 ? "warning" : "fail",
      slugMatches.length
        ? `The slug contains “${phrase}”.`
        : slugCoverage >= 0.5
          ? `The slug contains some of “${phrase}”. A slug with every main word of the keyphrase is stronger.`
          : `Add a short, hyphenated version of “${phrase}” to the URL slug.`,
      6,
      { matched: wordings(slugMatches) },
    );
  } else {
    addCheck(
      checks,
      "slug-phrase",
      "Keyphrase",
      "Keyphrase in URL slug",
      "info",
      "Add a URL slug to check whether it contains a clean version of the keyphrase.",
      6,
    );
  }

  if (tooShort) {
    addCheck(
      checks,
      "keyphrase-density",
      "Keyphrase",
      "Keyphrase use across the page",
      "info",
      `“${phrase}” appears ${occurrences} ${occurrences === 1 ? "time" : "times"} in ${words.toLocaleString()} words. Density is not judged under ${MIN_SCORABLE_WORDS} words, because a single mention would look like keyword stuffing. Write more first.`,
      7,
      { matched: wordings(pageMatches) },
    );
  } else {
    const densityStatus = statusForRange(density, 0.5, 3, 0.1);
    const lowerOccurrences = Math.ceil(words * 0.005);
    addCheck(
      checks,
      "keyphrase-density",
      "Keyphrase",
      "Keyphrase use across the page",
      densityStatus,
      `“${phrase}” appears ${occurrences} ${occurrences === 1 ? "time" : "times"} in ${words.toLocaleString()} words (${density.toFixed(2)}% density). Aim for 0.5% to 3%.${density < 0.5 ? ` Add it naturally at least ${Math.max(1, lowerOccurrences - occurrences)} more ${lowerOccurrences - occurrences === 1 ? "time" : "times"}, including later sections.` : density > 3 ? " Reduce repeated uses to avoid keyword stuffing." : ""}`,
      7,
      { matched: wordings(pageMatches) },
    );
  }

  if (paragraphs.length >= 3) {
    const paragraphMatches = paragraphs.map((paragraph) => findKeyphrase(paragraph, phrase));
    const positions = paragraphMatches
      .map((found, index) =>
        found.length ? index / Math.max(1, paragraphs.length - 1) : null,
      )
      .filter((position): position is number => position !== null);
    const spread = positions.length > 1 && Math.max(...positions) - Math.min(...positions) >= 0.55;
    addCheck(
      checks,
      "keyphrase-spread",
      "Keyphrase",
      "Keyphrase spread",
      spread ? "pass" : positions.length > 0 ? "warning" : "fail",
      spread
        ? `The keyphrase appears across ${positions.length} paragraphs from beginning to end.`
        : `The keyphrase is concentrated in ${positions.length} ${positions.length === 1 ? "paragraph" : "paragraphs"}. Spread it through the middle and conclusion.`,
      8,
      { matched: wordings(paragraphMatches.flat()) },
    );
  } else {
    addCheck(
      checks,
      "keyphrase-spread",
      "Keyphrase",
      "Keyphrase spread",
      "info",
      "Add at least three paragraphs to assess whether the keyphrase is distributed throughout.",
      8,
    );
  }

  if (headings.length) {
    // A subheading counts when the same matcher finds the keyphrase in it.
    const headingFinds = headings.map((heading) => findKeyphrase(heading, phrase));
    const headingMatches = headingFinds.filter((found) => found.length).length;
    const headingRate = (headingMatches / headings.length) * 100;
    const headingStatus = statusForRange(headingRate, 30, 75, 10);
    addCheck(
      checks,
      "keyphrase-headings",
      "Keyphrase",
      "Keyphrase in subheadings",
      headingStatus,
      `${headingMatches} of ${headings.length} subheadings (${headingRate.toFixed(0)}%) contain the keyphrase. Aim for 30% to 75%.`,
      9,
      { matched: wordings(headingFinds.flat()) },
    );
  } else {
    addCheck(
      checks,
      "keyphrase-headings",
      "Keyphrase",
      "Keyphrase in subheadings",
      html ? "warning" : "info",
      html
        ? "Add subheadings that use the keyphrase."
        : "Paste HTML or enter a URL to check your subheadings.",
      9,
    );
  }

  const sentences = splitSentences(text);
  const longSentences = sentences.filter((sentence) => wordCount(sentence) > 20).length;
  const longRate = sentences.length ? (longSentences / sentences.length) * 100 : 0;
  const longStatus = tooShort
    ? "info"
    : longRate <= 25
      ? "pass"
      : longRate <= 30
        ? "warning"
        : "fail";
  // Under the scoring minimum a single sentence swings these rates, so they are
  // shown as notes instead of fixes.
  const shortNote = tooShort ? ` Not judged under ${MIN_SCORABLE_WORDS} words.` : "";
  addCheck(
    checks,
    "long-sentences",
    "Readability",
    "Long sentences",
    longStatus,
    `${longSentences} of ${sentences.length} sentences (${longRate.toFixed(0)}%) exceed 20 words. Keep this below 25%.${shortNote}`,
    10,
  );

  const passivePattern =
    /\b(?:am|is|are|was|were|be|been|being|get|got)\s+(?:\w+ed|written|given|known|made|taken|seen|shown|built|done|found|left|sent|sold|told|bought|brought|kept|held|paid|read|run|set|spent|thought|won)\b/i;
  const passiveSentences = sentences.filter((sentence) => passivePattern.test(sentence)).length;
  const passiveRate = sentences.length ? (passiveSentences / sentences.length) * 100 : 0;
  const passiveStatus = tooShort
    ? "info"
    : passiveRate <= 10
      ? passiveRate > 8
        ? "warning"
        : "pass"
      : "fail";
  addCheck(
    checks,
    "passive-voice",
    "Readability",
    "Passive voice",
    passiveStatus,
    `${passiveSentences} of ${sentences.length} sentences (${passiveRate.toFixed(0)}%) may use passive voice. Keep it at or below 10%.${shortNote}`,
    11,
  );

  const longestParagraph = Math.max(0, ...paragraphs.map(wordCount));
  const longParagraphs = paragraphs.filter((paragraph) => wordCount(paragraph) > 150).length;
  addCheck(
    checks,
    "paragraph-length",
    "Readability",
    "Paragraph length",
    longParagraphs ? "fail" : longestParagraph > 125 ? "warning" : "pass",
    longParagraphs
      ? `${longParagraphs} ${longParagraphs === 1 ? "paragraph runs" : "paragraphs run"} over 150 words; the longest has ${longestParagraph}. Split them into shorter blocks.`
      : `No paragraph exceeds 150 words. The longest is ${longestParagraph} words.`,
    12,
  );

  const starts = sentences.map(
    (sentence) => sentence.match(/^([\p{L}\p{N}’'-]+)/u)?.[1]?.toLowerCase() ?? "",
  );
  const repeatedStarts = starts.some(
    (word, index) => !!word && starts[index + 1] === word && starts[index + 2] === word,
  );
  addCheck(
    checks,
    "repeated-openings",
    "Readability",
    "Repeated sentence openings",
    repeatedStarts ? "fail" : "pass",
    repeatedStarts
      ? "Three or more consecutive sentences start with the same word. Vary their openings."
      : "No three consecutive sentences begin with the same word.",
    13,
  );

  const transitionCount = sentences.filter((sentence) =>
    TRANSITIONS.some((transition) =>
      new RegExp(`\\b${escapeRegExp(transition)}\\b`, "i").test(sentence),
    ),
  ).length;
  const transitionRate = sentences.length ? (transitionCount / sentences.length) * 100 : 0;
  addCheck(
    checks,
    "transitions",
    "Readability",
    "Transition words",
    tooShort
      ? "info"
      : transitionRate >= 30
        ? "pass"
        : transitionRate >= 20
          ? "warning"
          : "fail",
    `${transitionCount} of ${sentences.length} sentences (${transitionRate.toFixed(0)}%) use a transition word. Aim for at least 30%.${shortNote}`,
    14,
  );

  if (html) {
    const h1Count = parsed?.document.querySelectorAll("h1").length ?? 0;
    addCheck(
      checks,
      "single-h1",
      "Structure",
      "One H1 heading",
      h1Count === 1 ? "pass" : h1Count === 0 ? "warning" : "fail",
      h1Count === 1
        ? "The page has exactly one H1."
        : h1Count === 0
          ? "Add one clear H1 as the page's main heading."
          : `The page has ${h1Count} H1 headings. Keep only one.`,
      15,
    );
  } else {
    addCheck(
      checks,
      "single-h1",
      "Structure",
      "One H1 heading",
      "info",
      "Plain text does not include heading markup; paste HTML to check for exactly one H1.",
      15,
    );
  }

  const sections = html && parsed ? sectionsOf(parsed.root) : paragraphs;
  const longestSection = Math.max(0, ...sections.map(wordCount));
  const oversizedSections = sections.filter((section) => wordCount(section) > 300).length;
  addCheck(
    checks,
    "section-length",
    "Structure",
    "Sections under 300 words",
    oversizedSections ? "fail" : longestSection > 250 ? "warning" : "pass",
    oversizedSections
      ? `${oversizedSections} section${oversizedSections === 1 ? " runs" : "s run"} over 300 words without a heading. Break up the longest section (${longestSection} words).`
      : `No section exceeds 300 words without a heading; the longest is ${longestSection} words.`,
    16,
  );

  const minimum = MIN_WORDS[input.contentType];
  const target = TARGET_WORDS[input.contentType];
  const typeLabel =
    input.contentType === "standard"
      ? "Standard blog post"
      : input.contentType === "cornerstone"
        ? "Cornerstone content"
        : "Product or service page";
  const wordStatus = words >= target ? "pass" : words >= minimum ? "warning" : "fail";
  addCheck(
    checks,
    "word-count",
    "Structure",
    "Content length",
    wordStatus,
    tooShort
      ? `${words.toLocaleString()} words is too short to score reliably, so the score is capped at ${TOO_SHORT_SCORE_CAP}. ${typeLabel} minimum: ${minimum.toLocaleString()} words; add at least ${(minimum - words).toLocaleString()} more, then run the audit again.`
      : words < minimum
      ? `${words.toLocaleString()} words. ${typeLabel} minimum: ${minimum.toLocaleString()} words; add at least ${(minimum - words).toLocaleString()} more.`
      : words < target
        ? `${words.toLocaleString()} words. That meets the ${minimum.toLocaleString()} word minimum for ${typeLabel.toLowerCase()}; the best length is ${target.toLocaleString()} words, so add about ${(target - words).toLocaleString()} more.`
        : `${words.toLocaleString()} words. ${typeLabel} target: ${target.toLocaleString()} words.`,
    17,
    { first: tooShort },
  );

  if (html) {
    let previousLevel = 0;
    const skipped = allHeadings.some((heading) => {
      const level = Number(heading.tagName.slice(1));
      const skip = previousLevel > 0 && level > previousLevel + 1;
      previousLevel = level;
      return skip;
    });
    addCheck(
      checks,
      "heading-order",
      "Structure",
      "Heading order",
      skipped ? "fail" : "pass",
      skipped
        ? "Heading levels skip a step (for example, H2 to H4). Keep the outline in order."
        : "The heading outline does not skip levels.",
      18,
    );
    const h1Text = pageH1?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    if (h1Text) {
      addCheck(
        checks,
        "h1-length",
        "Structure",
        "H1 length",
        h1Text.length <= 70 ? "pass" : "warning",
        h1Text.length <= 70
          ? `Your H1 is ${h1Text.length} characters, short enough to read at a glance.`
          : `Your H1 is ${h1Text.length} characters. Keep it under 70 so the main point lands at a glance.`,
        18,
      );
    }
  } else {
    addCheck(
      checks,
      "heading-order",
      "Structure",
      "Heading order",
      "info",
      "Paste HTML to inspect heading levels and their order.",
      18,
    );
  }

  const punctuationDash = /[\u2014\u2013]|\s-\s/.test(text);
  addCheck(
    checks,
    "dash-punctuation",
    "Content Quality",
    "Dash punctuation",
    punctuationDash ? "fail" : "pass",
    punctuationDash
      ? "The body uses an em dash, en dash, or spaced hyphen as punctuation. Replace it with a full stop, comma, or colon."
      : "No em dashes, en dashes, or spaced hyphens are used as punctuation.",
    19,
  );

  const lowerText = text.toLowerCase();
  const matchedRobotics = ROBOTIC_PHRASES.filter((phraseItem) => lowerText.includes(phraseItem));
  addCheck(
    checks,
    "robotic-phrases",
    "Content Quality",
    "Overused phrases",
    matchedRobotics.length ? "warning" : "pass",
    matchedRobotics.length
      ? `Consider replacing: ${matchedRobotics.map((item) => `“${item}”`).join(", ")}.`
      : "No flagged overused phrases were found.",
    20,
  );

  // A passing mention of forex or investing does not make a page financial
  // content; three or more mentions do.
  const financial = (text.match(new RegExp(FINANCIAL_TERMS.source, "gi")) ?? []).length >= 3;
  const disclaimer = RISK_TERMS.test(text);
  const riskStatus = financial ? (disclaimer ? "pass" : "fail") : "pass";
  addCheck(
    checks,
    "risk-disclaimer",
    "Content Quality",
    "Financial risk disclaimer",
    riskStatus,
    financial && !disclaimer
      ? "This page discusses financial topics but no risk disclaimer was found. Add a clear disclaimer that suits your content."
      : financial
        ? "A financial risk disclaimer appears in the content."
        : "No financial or trading topic was detected; a risk disclaimer is not flagged.",
    21,
  );

  // Work out the page's own domain from the fetched URL, the canonical tag, or
  // a full URL typed into the slug field. Relative links are always internal;
  // absolute links are internal only when they point at that same domain.
  const canonical = html
    ? (parsed?.document.querySelector("link[rel='canonical']")?.getAttribute("href") ?? "")
    : "";
  const slugUrl = /^https?:\/\//i.test(input.slug.trim()) ? input.slug.trim() : "";
  const pageUrl = input.pageUrl || canonical || slugUrl;
  const hostOf = (value: string) => {
    try {
      return new URL(value).hostname.toLowerCase().replace(/^www\./, "");
    } catch {
      return "";
    }
  };
  const baseHost = hostOf(pageUrl);
  const samePage = (href: string) => {
    try {
      const target = new URL(href, pageUrl || "https://local.invalid/");
      const here = new URL(pageUrl || "https://local.invalid/");
      return (
        target.pathname.replace(/\/$/, "") === here.pathname.replace(/\/$/, "") &&
        hostOf(target.href) === hostOf(here.href) &&
        !!pageUrl
      );
    } catch {
      return false;
    }
  };
  const links = Array.from(parsed?.root.querySelectorAll("a[href]") ?? []).filter((link) => {
    const href = (link.getAttribute("href") ?? "").trim();
    return (
      !!href &&
      !href.startsWith("#") &&
      !/^(mailto|tel|javascript):/i.test(href) &&
      !SHARE_LINK.test(href) &&
      !/[?&]p=\d+/.test(href) &&
      !samePage(href)
    );
  });
  const isAbsolute = (href: string) => /^(https?:)?\/\//i.test(href);
  const internalLinks = links.filter((link) => {
    const href = (link.getAttribute("href") ?? "").trim();
    if (!isAbsolute(href)) return true;
    return !!baseHost && hostOf(href.startsWith("//") ? `https:${href}` : href) === baseHost;
  });
  const outboundLinks = links.filter((link) => !internalLinks.includes(link));
  if (html) {
    const internalStatus =
      internalLinks.length >= 2 ? "pass" : internalLinks.length === 1 ? "warning" : "fail";
    addCheck(
      checks,
      "internal-links",
      "Content Quality",
      "Internal links",
      internalStatus,
      `${internalLinks.length} internal ${internalLinks.length === 1 ? "link" : "links"} in the content. Aim for at least 2 links to relevant pages on the same site.`,
      22,
    );
    // Informational only: some sites (GhostTraders, for one) deliberately link
    // out to nothing, so the count is reported but never scored.
    addCheck(
      checks,
      "outbound-links",
      "Content Quality",
      "Outbound links",
      "info",
      outboundLinks.length
        ? `${outboundLinks.length} outbound ${outboundLinks.length === 1 ? "link" : "links"} found. Link out only where a source genuinely helps the reader.`
        : "No outbound links found. That is fine if you prefer to keep all link value on your own site.",
      23,
    );
    const keyphraseAnchor = outboundLinks.find(
      (link) => findKeyphrase(link.textContent ?? "", phrase).length > 0,
    );
    addCheck(
      checks,
      "outbound-anchor",
      "Content Quality",
      "Outbound link anchor text",
      keyphraseAnchor ? "fail" : "pass",
      keyphraseAnchor
        ? `An outbound link uses “${keyphraseAnchor.textContent?.trim()}” as anchor text. Change the text so it does not target your focus keyphrase.`
        : "No outbound link uses the focus keyphrase as its anchor text.",
      24,
    );
    // Anchor text should say where a link goes. Image links use their alt text.
    const anchorText = (link: Element) =>
      (link.textContent?.trim() || link.querySelector("img")?.getAttribute("alt")?.trim() || "")
        .toLowerCase()
        .replace(/[^\p{L}\p{N} ]+/gu, "")
        .trim();
    const generic = links.filter((link) => GENERIC_ANCHORS.has(anchorText(link)));
    const examples = [...new Set(generic.map((link) => anchorText(link) || "(no text)"))].slice(
      0,
      3,
    );
    addCheck(
      checks,
      "generic-anchors",
      "Content Quality",
      "Descriptive anchor text",
      generic.length ? "warning" : "pass",
      generic.length
        ? `${generic.length} ${generic.length === 1 ? "link uses" : "links use"} vague anchor text (${examples.map((item) => `“${item}”`).join(", ")}). Say where each link goes instead.`
        : "Every link in the content uses descriptive anchor text.",
      24,
    );
  } else {
    for (const [id, title, priority] of [
      ["internal-links", "Internal links", 22],
      ["outbound-links", "Outbound links", 23],
      ["outbound-anchor", "Outbound link anchor text", 24],
    ] as const) {
      addCheck(
        checks,
        id,
        "Content Quality",
        title,
        "info",
        "Paste HTML or enter a URL to inspect links.",
        priority,
      );
    }
  }

  if (html) {
    // Decorative images hidden from screen readers rightly have empty alt text.
    const images = [
      ...(parsed?.featured ?? []),
      ...Array.from(parsed?.root.querySelectorAll("img") ?? []),
    ].filter(
      (image) =>
        image.getAttribute("aria-hidden") !== "true" &&
        !/^(presentation|none)$/i.test(image.getAttribute("role") ?? ""),
    );
    addCheck(
      checks,
      "image-count",
      "Images",
      "Image count",
      images.length >= 2 ? "pass" : images.length === 1 ? "warning" : "fail",
      `${images.length} ${images.length === 1 ? "image" : "images"} in the content${parsed?.featured.length ? ", including the featured image" : ""}. Aim for at least 2 relevant images.`,
      25,
    );
    const missingAlt = images.filter(
      (image) => !image.hasAttribute("alt") || !image.getAttribute("alt")?.trim(),
    );
    addCheck(
      checks,
      "image-alt",
      "Images",
      "Alt text on every image",
      !images.length ? "info" : missingAlt.length ? "fail" : "pass",
      !images.length
        ? "No images to check yet. Give each image you add a short description in its alt text."
        : missingAlt.length
          ? `${missingAlt.length} of ${images.length} ${images.length === 1 ? "image has" : "images have"} missing or empty alt text. Describe each image briefly.`
          : images.length === 1
            ? "The image has alt text."
            : `All ${images.length} images have alt text.`,
      26,
    );
    const altMatches = images.flatMap((image) =>
      findKeyphrase(image.getAttribute("alt") ?? "", phrase),
    );
    const phraseAlt = altMatches.length > 0;
    addCheck(
      checks,
      "image-keyphrase-alt",
      "Images",
      "Keyphrase in image alt text",
      !images.length ? "info" : phraseAlt ? "pass" : "warning",
      !images.length
        ? `No images to check yet. Once you add one, use “${phrase}” naturally in the alt text of a relevant image.`
        : phraseAlt
          ? "At least one image alt attribute includes the keyphrase."
          : `Add “${phrase}” naturally to the alt text of one relevant image.`,
      27,
      { matched: wordings(altMatches) },
    );
    const vague = images.filter((image) =>
      /^(image|photo|picture|graphic|img|banner|visual)\s*\d*$/i.test(
        image.getAttribute("alt")?.trim() ?? "",
      ),
    );
    addCheck(
      checks,
      "image-vague-alt",
      "Images",
      "Specific image descriptions",
      !images.length ? "info" : vague.length ? "fail" : "pass",
      !images.length
        ? "No images to check yet."
        : vague.length
          ? `${vague.length} image${vague.length === 1 ? " uses" : "s use"} vague alt text such as “image” or “photo”. Describe what each shows.`
          : "No vague or generic image alt text was found.",
      28,
    );
  }

  // Social sharing tags, for full pages only (fetched URLs or pasted full HTML).
  let social: SocialPreview | null = null;
  if (parsed?.fullPage) {
    const doc = parsed.document;
    const meta = (key: string) =>
      doc
        .querySelector(`meta[property="${key}" i], meta[name="${key}" i]`)
        ?.getAttribute("content")
        ?.trim() ?? "";
    const ogTitle = meta("og:title");
    const ogDescription = meta("og:description");
    const ogImage = meta("og:image");
    const ogUrl = meta("og:url");
    const twitterCard = meta("twitter:card");
    social = {
      title:
        meta("twitter:title") || ogTitle || doc.querySelector("title")?.textContent?.trim() || "",
      description: ogDescription || meta("twitter:description") || meta("description"),
      image: meta("twitter:image") || ogImage,
      url: ogUrl || pageUrl,
      siteName: meta("og:site_name") || hostOf(ogUrl || pageUrl),
      twitterCard,
    };
    addCheck(
      checks,
      "og-title",
      "Social Sharing",
      "Open Graph title",
      !ogTitle ? "fail" : ogTitle.length > 95 ? "warning" : "pass",
      !ogTitle
        ? "No og:title tag. Facebook, LinkedIn and WhatsApp may show the wrong title when this page is shared."
        : ogTitle.length > 95
          ? `og:title is ${ogTitle.length} characters and will be cut when shared. Keep it under 95.`
          : `og:title is set (${ogTitle.length} characters).`,
      30,
    );
    addCheck(
      checks,
      "og-description",
      "Social Sharing",
      "Open Graph description",
      !ogDescription ? "warning" : ogDescription.length > 200 ? "warning" : "pass",
      !ogDescription
        ? "No og:description tag. Platforms will guess a summary from the page instead."
        : ogDescription.length > 200
          ? `og:description is ${ogDescription.length} characters and will be cut. Keep it under 200.`
          : `og:description is set (${ogDescription.length} characters).`,
      31,
    );
    addCheck(
      checks,
      "og-image",
      "Social Sharing",
      "Open Graph image",
      ogImage ? "pass" : "fail",
      ogImage
        ? "og:image is set, so shared links show a picture."
        : "No og:image tag. Shared links will show without a picture, which gets far fewer clicks.",
      32,
    );
    if (ogImage) {
      const loaded = input.ogImageCheck;
      addCheck(
        checks,
        "og-image-loads",
        "Social Sharing",
        "Share image loads",
        !loaded ? "info" : loaded.ok ? "pass" : "fail",
        !loaded
          ? "Enter the page URL to check that the share image actually loads."
          : loaded.ok
            ? "The share image loads correctly."
            : `The share image does not load${loaded.status ? ` (HTTP ${loaded.status})` : loaded.error ? ` (${loaded.error})` : ""}. Shared links will show a blank space.`,
        33,
      );
    }
    const sameUrl = (a: string, b: string) =>
      !!a && !!b && a.replace(/\/+$/, "").toLowerCase() === b.replace(/\/+$/, "").toLowerCase();
    const expectedUrl = canonical || input.pageUrl || "";
    addCheck(
      checks,
      "og-url",
      "Social Sharing",
      "Open Graph URL",
      !ogUrl ? "warning" : !expectedUrl || sameUrl(ogUrl, expectedUrl) ? "pass" : "warning",
      !ogUrl
        ? "No og:url tag. Shares of this page may be counted against different addresses."
        : !expectedUrl || sameUrl(ogUrl, expectedUrl)
          ? "og:url matches the page address."
          : `og:url (${ogUrl}) does not match the page address (${expectedUrl}).`,
      34,
    );
    addCheck(
      checks,
      "twitter-card",
      "Social Sharing",
      "X (Twitter) card",
      twitterCard ? "pass" : "warning",
      twitterCard
        ? `twitter:card is set to “${twitterCard}”.`
        : "No twitter:card tag. X will show a small summary card; add summary_large_image for a full width image.",
      35,
    );
  }

  // Heading outline for the results panel.
  const outline: HeadingOutlineItem[] = [];
  let lastLevel = 0;
  for (const heading of allHeadings) {
    const level = Number(heading.tagName.slice(1));
    outline.push({
      level,
      text: (heading.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 140),
      skipped: lastLevel > 0 && level > lastLevel + 1,
    });
    lastLevel = level;
  }

  const count = (status: AuditStatus) => checks.filter((check) => check.status === status).length;
  const summary = {
    pass: count("pass"),
    warning: count("warning"),
    fail: count("fail"),
    info: count("info"),
  };
  const rawScore = scoreChecks(checks);
  // A short snippet can pass most checks by accident, so its score is capped.
  const score = tooShort ? Math.min(rawScore, TOO_SHORT_SCORE_CAP) : rawScore;
  const band = tooShort ? TOO_SHORT_BAND : bandFor(score);
  const result: AuditResult = { score, band, summary, checks, wordCount: words, outline, social };
  if (tooShort) result.tooShort = true;
  return result;
}

export const contentMinimums = MIN_WORDS;
export const contentTargets = TARGET_WORDS;

// Weighted score: a pass earns the check's full weight, a warning half of it,
// a fail nothing. Info results are left out completely.
export function scoreChecks(checks: AuditCheck[]) {
  const scored = checks.filter((check) => check.status !== "info" && check.weight > 0);
  const total = scored.reduce((sum, check) => sum + check.weight, 0);
  if (!total) return 0;
  const earned = scored.reduce(
    (sum, check) =>
      sum +
      (check.status === "pass" ? check.weight : check.status === "warning" ? check.weight / 2 : 0),
    0,
  );
  return Math.round((earned / total) * 100);
}

// Tested from the lowest band up so no band can be skipped.
export function bandFor(score: number) {
  if (score < 40) return "Major issues, do not publish yet";
  if (score < 65) return "Needs real work";
  if (score < 85) return "Good, a few fixes first";
  return "Great, ready to publish";
}

// Fix list order: a pinned check first (content too short), then fails before
// warnings, heavier checks first.
export function prioritisedFixes(checks: AuditCheck[]) {
  const rank = { fail: 0, warning: 1, pass: 2, info: 3 } as const;
  return checks
    .filter((check) => check.status === "fail" || check.status === "warning")
    .sort(
      (a, b) =>
        Number(!!b.first) - Number(!!a.first) ||
        rank[a.status] - rank[b.status] ||
        b.weight - a.weight ||
        a.priority - b.priority,
    );
}
