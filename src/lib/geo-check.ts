// GEO page check (ForgeXD GEO Framework and GEO Playbook). Measures what can
// be measured on one page; Level 3 (earned presence) is never crawled. Pure
// functions over a parsed Document, so it runs in the browser and in tests.
// Rules: docs/seo-tool-build-guide.md, section 2.11.
import { crawlerAccess, type AccessInput } from "./ai-access";

export type Rating = "weak" | "developing" | "strong";

export type GeoCheckItem = {
  id: string;
  label: string;
  rating: Rating;
  found: string;
  fix: string | null;
  /** The exact places on the page the check refers to, shown under the fix. */
  examples?: { label: string; items: string[]; more: number } | undefined;
};

export type GeoGroupId = "access" | "level1" | "level2";
export type GeoGroup = { id: GeoGroupId; label: string; checks: GeoCheckItem[] };

export type GeoResult = {
  url: string;
  title: string;
  score: number;
  rating: Rating;
  groups: GeoGroup[];
  words: number;
};

const MAX_EXAMPLES = 6;

function cut(text: string, max = 220): string {
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

/** Attaches evidence to a check that is not Strong. */
function withExamples(item: GeoCheckItem, label: string, list: string[]): GeoCheckItem {
  if (item.rating === "strong" || !list.length) return item;
  return {
    ...item,
    examples: {
      label,
      items: list.slice(0, MAX_EXAMPLES).map((t) => cut(t)),
      more: Math.max(0, list.length - MAX_EXAMPLES),
    },
  };
}

const POINTS: Record<Rating, number> = { weak: 0, developing: 1, strong: 2 };

export function ratingFor(score: number): Rating {
  if (score >= 75) return "strong";
  if (score >= 40) return "developing";
  return "weak";
}

const STOP = new Set(
  "a an and are as at be by for from how i in is it its of on or our the this to was what when where which who why will with you your vs".split(
    " ",
  ),
);

function words(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

function clean(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

export function terms(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 2 && !STOP.has(w)),
  );
}

export function overlap(a: string, b: string): number {
  const ta = terms(a);
  const tb = terms(b);
  if (!ta.size || !tb.size) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared += 1;
  return shared / Math.min(ta.size, tb.size);
}

function squash(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/** The article body: article, then main, then the body without page chrome. */
export function mainContent(doc: Document): Element {
  const candidates = [...doc.querySelectorAll("article, main, [role=main]")];
  const best = candidates.sort(
    (a, b) => words(b.textContent ?? "").length - words(a.textContent ?? "").length,
  )[0];
  const root = (best ?? doc.body ?? doc.documentElement).cloneNode(true) as Element;
  root
    .querySelectorAll(
      "script, style, noscript, template, nav, header, footer, aside, form, [role=navigation], [aria-hidden=true]",
    )
    .forEach((el) => el.remove());
  return root;
}

const BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, blockquote, td, dd";
const QUESTION =
  /^(what|how|why|when|where|which|who|can|could|does|do|did|is|are|should|will|would)\b/i;
const DEFINES =
  /\b(is|are|means|refers to|helps|lets|allows|gives|shows|works by|is when|stands for)\b/i;
const FIGURE =
  /(\d+(?:[.,]\d+)?\s?%|[$€£R]\s?\d|\b(?:19|20)\d{2}\b|\b\d{2,}(?:[.,]\d+)?\b|\b\d+[.,]\d+\b)/;
const ATTRIBUTED =
  /\b(according to|study|studies|survey|research|report(?:ed|s)?|data (?:from|shows?)|found that|analysis of|source[sd]?|measured|tested|our (?:clients?|students?|customers?|data|results?))\b/i;

function blockList(root: Element) {
  let offset = 0;
  return [...root.querySelectorAll(BLOCKS)]
    .filter((el) => !el.querySelector(BLOCKS) || el.tagName === "LI")
    .map((el) => {
      const text = clean(el.textContent);
      const item = { el, text, offset, count: words(text).length };
      offset += item.count;
      return item;
    });
}

export function meta(doc: Document, key: string): string {
  const el =
    doc.querySelector(`meta[property="${key}"]`) ?? doc.querySelector(`meta[name="${key}"]`);
  return clean(el?.getAttribute("content"));
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/)
    .map((s) => s.trim())
    .filter((s) => words(s).length >= 4);
}

// ---------------------------------------------------------------------------

function answerFirst(blocks: ReturnType<typeof blockList>, h1: string): GeoCheckItem {
  const opening = blocks
    .filter((b) => !/^H[1-6]$/.test(b.el.tagName) && b.offset < 150)
    .map((b) => b.text)
    .join(" ");
  const first150 = words(opening).slice(0, 150).join(" ");
  const base = {
    id: "answer-first",
    label: "Answer in the first 150 words",
  };
  const openingLines = sentences(first150).slice(0, 2);
  const show = (item: GeoCheckItem) =>
    withExamples(item, "Your opening", openingLines.length ? [openingLines.join(" ")] : []);
  if (words(first150).length < 40) {
    return {
      ...base,
      rating: "weak",
      found: "The page opens with very little body text.",
      fix: "Open with a short paragraph that answers the page's main question directly.",
    };
  }
  const direct = sentences(first150).find((s) => DEFINES.test(s) && overlap(s, h1) > 0);
  if (direct) {
    return {
      ...base,
      rating: "strong",
      found: `The opening answers the topic directly: "${direct.slice(0, 140)}${direct.length > 140 ? "…" : ""}"`,
      fix: null,
    };
  }
  if (overlap(first150, h1) > 0) {
    return show({
      ...base,
      rating: "developing",
      found: "The opening mentions the topic but does not state a clear answer or definition.",
      fix: "Make the first or second sentence a plain answer: what it is, or what the reader will get.",
    });
  }
  return show({
    ...base,
    rating: "weak",
    found: "The first 150 words do not mention the page's main topic.",
    fix: "Move the direct answer to the top. AI tools often quote the opening section.",
  });
}

function summaryList(root: Element, total: number): GeoCheckItem {
  const base = { id: "summary-list", label: "Summary list near the top" };
  const blocks = blockList(root);
  const lists = [...root.querySelectorAll("ul, ol")].filter((list) => {
    const items = [...list.children].filter((c) => c.tagName === "LI");
    return items.length >= 3 && items.every((li) => words(clean(li.textContent)).length <= 40);
  });
  const offsets = lists.map((list) => blocks.find((b) => list.contains(b.el))?.offset ?? total);
  const early = offsets.some((o) => total > 0 && o / total <= 1 / 3);
  if (early) {
    return {
      ...base,
      rating: "strong",
      found: "A list of key points appears in the first third of the page.",
      fix: null,
    };
  }
  if (lists.length) {
    const where = lists.map((list, i) => {
      const first = clean(list.querySelector("li")?.textContent);
      const down = total > 0 ? Math.round(((offsets[i] ?? total) / total) * 100) : 0;
      return `About ${down}% down the page, starting "${cut(first, 90)}"`;
    });
    return withExamples(
      {
        ...base,
        rating: "developing",
        found: "The page has lists, but none in the first third.",
        fix: "Add a short bulleted summary of the key points near the top. Many AI citations come from the first third of a page.",
      },
      "Lists found",
      where,
    );
  }
  return {
    ...base,
    rating: "weak",
    found: "No bulleted or numbered summary was found.",
    fix: "Add a 3 to 6 point summary list near the top of the page.",
  };
}

function questionHeadings(root: Element): GeoCheckItem {
  const base = { id: "question-headings", label: "Question or answer headings" };
  const headings = [...root.querySelectorAll("h2, h3")]
    .map((h) => clean(h.textContent))
    .filter(Boolean);
  if (!headings.length) {
    return {
      ...base,
      rating: "weak",
      found: "The page has no H2 or H3 headings.",
      fix: 'Break the page into sections with headings like "What is X" and "How to do X".',
    };
  }
  const isAsking = (h: string) => h.endsWith("?") || QUESTION.test(h) || /^how to\b/i.test(h);
  const asking = headings.filter(isAsking);
  const rewrite = headings.filter((h) => !isAsking(h));
  const share = asking.length / headings.length;
  const found = `${asking.length} of ${headings.length} headings are questions or direct answers.`;
  if (asking.length >= 2 && share >= 0.4) return { ...base, rating: "strong", found, fix: null };
  if (asking.length >= 1) {
    return withExamples(
      {
        ...base,
        rating: "developing",
        found,
        fix: "Rewrite more headings as the questions your readers ask. They are easier for AI tools to cite than creative headings.",
      },
      "Headings to rewrite",
      rewrite,
    );
  }
  return withExamples(
    {
      ...base,
      rating: "weak",
      found,
      fix: 'Rewrite headings as questions or direct answers, for example "What is X" or "How to do X".',
    },
    "Headings to rewrite",
    rewrite,
  );
}

function specificClaims(paragraphs: string[]): GeoCheckItem {
  const base = { id: "specific-claims", label: "Specific, verifiable claims" }; // Split each block on its own so list items never merge with the next paragraph.
  const all = paragraphs.flatMap((p) => sentences(p));
  const specific = all.filter((s) => FIGURE.test(s));
  const attributed = all.filter((s) => ATTRIBUTED.test(s));
  const unsourced = specific.filter((s) => !ATTRIBUTED.test(s));
  const found = `${specific.length} sentence${specific.length === 1 ? "" : "s"} with specific figures, ${attributed.length} with a named source or evidence.`;
  if (specific.length >= 5 && attributed.length >= 1) {
    return { ...base, rating: "strong", found, fix: null };
  }
  if (specific.length >= 2) {
    return withExamples(
      {
        ...base,
        rating: "developing",
        found,
        fix:
          attributed.length === 0
            ? "Say where your figures come from: your own data, a named study or a real outcome."
            : "Add more specific numbers, dates and outcomes. Vague statements are skipped; specific ones are cited.",
      },
      attributed.length === 0 ? "Figures with no source yet" : "Your specific claims so far",
      attributed.length === 0 ? unsourced : specific,
    );
  }
  return {
    ...base,
    rating: "weak",
    found,
    fix: "Replace general statements with specific, checkable facts: numbers, dates, named methods and real results.",
  };
}

const ARTICLE = /^(Article|BlogPosting|NewsArticle|TechArticle|Report|ScholarlyArticle)$/;
const GENERIC =
  /^(WebPage|WebSite|BreadcrumbList|Organization|ImageObject|SiteNavigationElement|SearchAction|ReadAction|Person|WPHeader|WPFooter|ListItem|EntryPoint)$/;

function schemaCheck(doc: Document): GeoCheckItem {
  const base = { id: "schema", label: "Schema present and correctly typed" };
  const scripts = [...doc.querySelectorAll('script[type="application/ld+json"]')];
  if (!scripts.length) {
    return {
      ...base,
      rating: "weak",
      found: "No structured data (JSON-LD schema) was found.",
      fix: "Add schema that matches the page: Article or BlogPosting for posts, FAQPage for questions, Service or Product for offers.",
    };
  }
  const nodes: Record<string, unknown>[] = [];
  let invalid = 0;
  const collect = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object") {
      const node = value as Record<string, unknown>;
      nodes.push(node);
      if (node["@graph"]) collect(node["@graph"]);
    }
  };
  for (const script of scripts) {
    try {
      collect(JSON.parse(script.textContent ?? ""));
    } catch {
      invalid += 1;
    }
  }
  const typeOf = (n: Record<string, unknown>) =>
    ([] as unknown[]).concat(n["@type"] ?? []).filter((t): t is string => typeof t === "string");
  const types = [...new Set(nodes.flatMap(typeOf))];
  const specific = nodes.filter((n) => typeOf(n).some((t) => !GENERIC.test(t)));
  if (invalid && !nodes.length) {
    return {
      ...base,
      rating: "weak",
      found: "The schema on this page has JSON errors, so it cannot be read.",
      fix: "Fix the JSON-LD so it parses. Test it in Google's Rich Results Test.",
    };
  }
  const missing: string[] = [];
  for (const node of specific) {
    const t = typeOf(node);
    if (t.some((x) => ARTICLE.test(x))) {
      for (const prop of ["headline", "author", "datePublished"]) {
        if (!node[prop]) missing.push(`${t[0]} ${prop}`);
      }
    }
    if (t.includes("FAQPage") && !node["mainEntity"]) missing.push("FAQPage mainEntity");
    if (t.some((x) => /^(Product|Service|Course)$/.test(x)) && !node["name"]) {
      missing.push(`${t[0]} name`);
    }
  }
  const found = `Types found: ${types.join(", ") || "none"}.${invalid ? ` ${invalid} block${invalid === 1 ? " has" : "s have"} JSON errors.` : ""}`;
  if (specific.length && !missing.length && !invalid) {
    return { ...base, rating: "strong", found, fix: null };
  }
  return {
    ...base,
    rating: "developing",
    found: missing.length ? `${found} Missing: ${missing.slice(0, 4).join(", ")}.` : found,
    fix: specific.length
      ? "Complete the missing schema properties and fix any errors."
      : "The schema only describes the website. Add a type for this page's content, such as Article, FAQPage or Service.",
  };
}

function openGraph(doc: Document, pageUrl: string, title: string): GeoCheckItem {
  const base = { id: "open-graph", label: "Open Graph matches the page" };
  const og = {
    title: meta(doc, "og:title"),
    description: meta(doc, "og:description"),
    url: meta(doc, "og:url"),
    image: meta(doc, "og:image"),
  };
  const present = Object.entries(og).filter(([, v]) => v);
  const problems: string[] = [];
  for (const [key, value] of Object.entries(og)) if (!value) problems.push(`og:${key} is missing`);
  if (og.title && title && overlap(og.title, title) < 0.5) {
    problems.push("og:title does not match the page title");
  }
  if (og.url) {
    try {
      const a = new URL(og.url, pageUrl);
      const b = new URL(pageUrl);
      const path = (u: URL) => u.pathname.replace(/\/+$/, "") || "/";
      if (
        a.hostname.replace(/^www\./, "") !== b.hostname.replace(/^www\./, "") ||
        path(a) !== path(b)
      ) {
        problems.push("og:url points to a different page");
      }
    } catch {
      problems.push("og:url is not a valid address");
    }
  }
  if (!problems.length) {
    return {
      ...base,
      rating: "strong",
      found: "All four Open Graph tags are set and match this page.",
      fix: null,
    };
  }
  return withExamples(
    {
      ...base,
      rating: present.length >= 2 ? "developing" : "weak",
      found: `${problems.slice(0, 3).join("; ")}.`,
      fix: "Set og:title, og:description, og:url and og:image for this page, so every platform describes it the same way.",
    },
    "What the page has now",
    [
      `Page title: ${title || "none"}`,
      `og:title: ${og.title || "missing"}`,
      `og:url: ${og.url || "missing"}`,
      `og:description: ${og.description || "missing"}`,
      `og:image: ${og.image || "missing"}`,
    ],
  );
}

function metaDescription(
  doc: Document,
  pageUrl: string,
  homeDescription: string | null,
): GeoCheckItem {
  const base = { id: "meta-description", label: "Meta description is unique" };
  const description = meta(doc, "description");
  if (!description) {
    return {
      ...base,
      rating: "weak",
      found: "This page has no meta description.",
      fix: "Write a meta description of 120 to 156 characters that describes this page only.",
    };
  }
  const isHome = (() => {
    try {
      return new URL(pageUrl).pathname.replace(/\/+$/, "") === "";
    } catch {
      return false;
    }
  })();
  if (!isHome && homeDescription && squash(homeDescription) === squash(description)) {
    return withExamples(
      {
        ...base,
        rating: "weak",
        found: "This page uses the same meta description as the homepage.",
        fix: "Write a description for this page. A copied site description tells AI tools nothing about the page.",
      },
      "Current description",
      [description],
    );
  }
  const length = description.length;
  if (length >= 120 && length <= 156) {
    return {
      ...base,
      rating: "strong",
      found: `Unique description, ${length} characters.`,
      fix: null,
    };
  }
  return withExamples(
    {
      ...base,
      rating: "developing",
      found: `Unique description, ${length} characters.`,
      fix:
        length < 120
          ? `Add at least ${120 - length} characters, staying under 156, so it uses the space Google shows.`
          : `Trim at least ${length - 156} characters so Google does not cut it off.`,
    },
    "Current description",
    [description],
  );
}

function closingAnchor(
  blocks: ReturnType<typeof blockList>,
  brands: string[],
  fullText: string,
): GeoCheckItem {
  const base = { id: "closing-anchor", label: "Closing section names the brand" };
  const keys = brands.map(squash).filter((b) => b.length >= 3);
  const body = blocks.filter((b) => b.el.tagName === "P" || b.el.tagName === "LI");
  const tail = body
    .slice(-3)
    .map((b) => b.text)
    .join(" ");
  const names = (text: string) => keys.some((k) => squash(text).includes(k));
  if (keys.length && names(tail)) {
    return {
      ...base,
      rating: "strong",
      found: "The closing section names the brand.",
      fix: null,
    };
  }
  const closing = tail ? [tail] : [];
  if (keys.length && names(fullText)) {
    return withExamples(
      {
        ...base,
        rating: "developing",
        found: "The brand is named on the page, but not in the closing section.",
        fix: "End with a short conclusion that names the brand and its point of view. It gives AI tools an attribution anchor.",
      },
      "Your closing text",
      closing,
    );
  }
  return withExamples(
    {
      ...base,
      rating: "weak",
      found: "The page content never names the brand.",
      fix: "Name the brand in the content, and close with a short section that states its position.",
    },
    "Your closing text",
    closing,
  );
}

/** Brand names for the closing check: og:site_name, schema publisher and the domain. */
export function brandNames(doc: Document, pageUrl: string): string[] {
  const names = new Set<string>();
  const site = meta(doc, "og:site_name");
  if (site) names.add(site);
  try {
    const host = new URL(pageUrl).hostname.replace(/^www\./, "");
    const stem = host.split(".")[0];
    if (stem) names.add(stem);
  } catch {
    /* ignore */
  }
  return [...names];
}

/**
 * AI assistants mostly read the page's HTML without running its JavaScript, so
 * the text in the HTML is what they get. This page check reads the same HTML.
 */
function readableWithoutJs(doc: Document, total: number): GeoCheckItem {
  const base = { id: "no-javascript", label: "Readable without JavaScript" };
  const shell = doc.querySelector("#root, #__next, #app, #__nuxt, #___gatsby, [data-reactroot]");
  const scripts = doc.querySelectorAll("script[src]").length;
  if (total >= 250)
    return {
      ...base,
      rating: "strong",
      found: `${total.toLocaleString("en-US")} words of text are in the page's HTML, so assistants that do not run JavaScript can read it.`,
      fix: null,
    };
  const likelyScript = Boolean(shell) || scripts >= 8;
  if (total >= 80)
    return {
      ...base,
      rating: "developing",
      found: `Only ${total} words of text are in the page's HTML.${likelyScript ? " The rest may load with JavaScript, which ChatGPT, Claude and Perplexity do not run." : ""}`,
      fix: likelyScript
        ? "Make sure the main content is in the HTML the server sends (server rendering or prerendering), not added by JavaScript afterwards."
        : "If this page has more to say, add it as text on the page. Short pages give assistants little to cite.",
    };
  return {
    ...base,
    rating: "weak",
    found: `AI assistants that do not run JavaScript see almost nothing here: ${total} words of text in the page's HTML.${likelyScript ? " The content appears to load with JavaScript." : ""}`,
    fix: "Serve the main content as HTML from the server (server rendering, prerendering or a static page). Until then ChatGPT, Claude and Perplexity cannot read or cite this page.",
  };
}

/** Dates and authors anywhere in the page's schema. */
function schemaFacts(doc: Document): { dates: string[]; authors: string[] } {
  const dates: string[] = [];
  const authors: string[] = [];
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    const o = node as Record<string, unknown>;
    for (const k of ["dateModified", "datePublished"])
      if (typeof o[k] === "string") dates.push(o[k] as string);
    const a = o["author"];
    for (const one of ([] as unknown[]).concat(a ?? [])) {
      if (typeof one === "string" && one.trim()) authors.push(one.trim());
      else if (
        one &&
        typeof one === "object" &&
        typeof (one as Record<string, unknown>)["name"] === "string"
      )
        authors.push(String((one as Record<string, unknown>)["name"]).trim());
    }
    if (o["@graph"]) visit(o["@graph"]);
  };
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    try {
      visit(JSON.parse(s.textContent ?? ""));
    } catch {
      /* ignore broken schema */
    }
  });
  return { dates, authors: authors.filter(Boolean) };
}

/** A date the page was updated or published, and a named author: trust signals assistants weigh. */
function freshnessCheck(doc: Document, now: Date): GeoCheckItem {
  const base = { id: "date-author", label: "Updated date and named author" };
  const facts = schemaFacts(doc);
  const dates = [
    ...facts.dates,
    meta(doc, "article:modified_time"),
    meta(doc, "article:published_time"),
    ...[...doc.querySelectorAll("time[datetime]")].map((t) => t.getAttribute("datetime") ?? ""),
  ]
    .map((d) => Date.parse(d))
    .filter((t) => Number.isFinite(t) && t <= now.getTime() + 86_400_000);
  const latest = dates.length ? Math.max(...dates) : null;
  const author =
    facts.authors[0] ||
    meta(doc, "author") ||
    clean(doc.querySelector('[rel="author"]')?.textContent) ||
    "";
  const months = latest === null ? null : (now.getTime() - latest) / (30.4 * 86_400_000);
  const when = latest === null ? null : new Date(latest).toISOString().slice(0, 10);
  const found = [
    when
      ? `Latest date on the page: ${when}${months !== null && months > 18 ? ", over 18 months ago" : ""}.`
      : "No published or updated date found.",
    author ? `Author: ${cut(author, 80)}.` : "No named author found.",
  ].join(" ");
  if (latest !== null && months !== null && months <= 18 && author)
    return { ...base, rating: "strong", found, fix: null };
  if (latest !== null || author)
    return {
      ...base,
      rating: "developing",
      found,
      fix: !author
        ? "Name the author, with their role or credentials, in the byline and in the article schema."
        : latest === null
          ? "Show when the page was last updated, and add dateModified to the schema."
          : "Review the content and update it, then show the new updated date.",
    };
  return {
    ...base,
    rating: "weak",
    found,
    fix: "Show a visible updated date and a named author with their credentials, and add dateModified and author to the schema. Assistants weigh who wrote a page and how current it is.",
  };
}

export function analyseGeo(
  doc: Document,
  pageUrl: string,
  homeDescription: string | null = null,
  access: AccessInput | null = null,
  now = new Date(),
): GeoResult {
  const root = mainContent(doc);
  const blocks = blockList(root);
  const text = blocks
    .filter((b) => !/^H[1-6]$/.test(b.el.tagName))
    .map((b) => b.text)
    .join(" ");
  const total = blocks.reduce((sum, b) => sum + b.count, 0);
  const title = clean(doc.querySelector("title")?.textContent);
  const h1 = clean(doc.querySelector("h1")?.textContent) || title;

  const level1: GeoCheckItem[] = [
    specificClaims(blocks.filter((b) => !/^H[1-6]$/.test(b.el.tagName)).map((b) => b.text)),
    schemaCheck(doc),
    openGraph(doc, pageUrl, title || h1),
    metaDescription(doc, pageUrl, homeDescription),
    freshnessCheck(doc, now),
  ];
  const reach: GeoCheckItem[] = [
    ...(access ? [crawlerAccess(access, pageUrl)] : []),
    readableWithoutJs(doc, total),
  ];
  const level2: GeoCheckItem[] = [
    answerFirst(blocks, h1),
    summaryList(root, total),
    questionHeadings(root),
    closingAnchor(blocks, brandNames(doc, pageUrl), text),
  ];
  const all = [...reach, ...level1, ...level2];
  const score = Math.round(
    (all.reduce((sum, c) => sum + POINTS[c.rating], 0) / (all.length * 2)) * 100,
  );
  return {
    url: pageUrl,
    title: h1 || title,
    score,
    rating: ratingFor(score),
    words: total,
    groups: [
      { id: "access", label: "Can AI assistants read it", checks: reach },
      { id: "level1", label: "AI Identity and Clarity", checks: level1 },
      { id: "level2", label: "Citation Structure", checks: level2 },
    ],
  };
}

/** The homepage meta description, used to spot copied descriptions. */
export function descriptionOf(doc: Document): string | null {
  return meta(doc, "description") || null;
}

/** Validates a stored result coming back from the browser. */
export function cleanGeoResult(input: unknown): GeoResult | null {
  if (!input || typeof input !== "object") return null;
  const r = input as Record<string, unknown>;
  const rating = (v: unknown): Rating | null =>
    v === "weak" || v === "developing" || v === "strong" ? v : null;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  if (!Array.isArray(r["groups"]) || typeof r["score"] !== "number") return null;
  const groups: GeoGroup[] = [];
  for (const g of r["groups"].slice(0, 4) as Record<string, unknown>[]) {
    if (
      !g ||
      (g["id"] !== "access" && g["id"] !== "level1" && g["id"] !== "level2") ||
      !Array.isArray(g["checks"])
    ) {
      return null;
    }
    const checks: GeoCheckItem[] = [];
    for (const c of g["checks"].slice(0, 12) as Record<string, unknown>[]) {
      const rt = rating(c?.["rating"]);
      if (!rt) return null;
      const ex = c["examples"] as Record<string, unknown> | undefined;
      const items = Array.isArray(ex?.["items"])
        ? (ex["items"] as unknown[]).slice(0, MAX_EXAMPLES).map((t) => str(t, 400))
        : [];
      const item: GeoCheckItem = {
        id: str(c["id"], 40),
        label: str(c["label"], 120),
        rating: rt,
        found: str(c["found"], 600),
        fix: c["fix"] ? str(c["fix"], 400) : null,
      };
      if (items.length) {
        item.examples = {
          label: str(ex?.["label"], 80),
          items,
          more: typeof ex?.["more"] === "number" ? Math.max(0, Math.round(ex["more"])) : 0,
        };
      }
      checks.push(item);
    }
    groups.push({ id: g["id"] as GeoGroupId, label: str(g["label"], 80), checks });
  }
  const score = Math.max(0, Math.min(100, Math.round(r["score"])));
  return {
    url: str(r["url"], 2048),
    title: str(r["title"], 300),
    score,
    rating: ratingFor(score),
    words: typeof r["words"] === "number" ? Math.max(0, Math.round(r["words"])) : 0,
    groups,
  };
}
