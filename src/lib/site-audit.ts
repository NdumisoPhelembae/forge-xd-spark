// Site audit and SEO Audit Action Memo (ForgeXD SEO Audit SOP, Phases 2 to 4).
// Pure functions: HTML reading for the crawler, robots.txt rules, and the
// analysis that turns crawled pages into the error log and the memo.
// Rules: docs/seo-tool-build-guide.md, section 2.12.

export type Severity = "Critical" | "High" | "Medium";

export type IssueType =
  | "robots_blocked"
  | "ai_search_blocked"
  | "broken_page"
  | "missing_title"
  | "redirected_link"
  | "missing_meta"
  | "noindex_in_sitemap"
  | "slow_lcp"
  | "duplicate_meta"
  | "duplicate_title"
  | "title_length"
  | "meta_length"
  | "schema_invalid"
  | "schema_incomplete"
  | "schema_missing";

export type CrawledPage = {
  url: string;
  status: number; // 0 when the request failed
  error?: string;
  redirectTo?: string;
  title?: string;
  meta?: string;
  noindex?: boolean;
  canonical?: string;
  html?: boolean;
  /** Recognised from the HTML as not meant for search (pagination, cart, checkout, account). */
  skip?: SkipReason;
  depth: number;
  inSitemap: boolean;
  /** Pages that link here (capped). */
  linkedFrom: string[];
  inlinks: number;
  /** Structured data types on the page (crawls from 3 December 2026). */
  schemaTypes?: string[];
  /** JSON-LD blocks that do not parse. */
  schemaInvalid?: number;
  /** Required properties missing, as "Article: author". */
  schemaMissing?: string[];
};

export type SpeedResult = {
  url: string;
  source: "field" | "lab";
  lcp: number | null; // seconds
  fcp: number | null; // seconds
  cls: number | null;
  inp?: number | null; // milliseconds, field only
};

export type Issue = {
  type: IssueType;
  severity: Severity;
  url: string;
  detail: string;
  linkedFrom?: string[];
};

export type IssueGroup = {
  type: IssueType;
  severity: Severity;
  title: string;
  impact: string;
  steps: string[];
  week: 1 | 2 | 3;
  issues: Issue[];
};

export type AuditSummary = {
  pagesCrawled: number;
  htmlPages: number;
  limitReached: boolean;
  /** Why the crawl stopped before every page was checked (older audits: pages). */
  stopReason?: "pages" | "time";
  /** The site answered slowly, so the crawl went gently. */
  slowed?: boolean;
  robotsNote: string;
  sitemapPages: number;
  counts: Record<Severity, number>;
  /**
   * AI search readiness (audits from 1 December 2026): AI crawlers blocked in
   * robots.txt, and whether the site publishes an llms.txt file.
   */
  ai?: { blocked: string[]; llmsTxt: boolean | null };
  /** Structured data coverage (crawls from 3 December 2026). */
  schema?: { pages: number; withSchema: number; types: Record<string, number> };
  /**
   * Pages left out because they are not meant for search (8 December 2026):
   * paginated archives, cart, checkout, account and certificate pages, and
   * the patterns the user marked. Counted by distinct address.
   */
  skipped?: { pagination: number; utility: number; yours: number; patterns: string[] };
};

export type AuditResult = {
  summary: AuditSummary;
  groups: IssueGroup[];
  speed: SpeedResult[];
  speedCheckedAt: string | null;
  speedNote: string;
  cannibalisation: { count: number; checkedAt: string } | null;
  /** Every issue before pages not meant for search were left out, so a skip can be undone. */
  allIssues?: Issue[];
  /** Pages the crawler recognised from their HTML as not meant for search. */
  skipHints?: Record<string, SkipReason>;
};

// ---------- HTML reading (server side, no DOM) ----------

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : null;
}

export type ParsedPage = {
  title: string;
  meta: string;
  noindex: boolean;
  canonical: string | null;
  links: string[];
  schema: SchemaRead;
  /** Recognised from the HTML as a page not meant for search. */
  skip: SkipReason | null;
};

export type SchemaRead = { types: string[]; invalid: number; missing: string[] };

/**
 * Properties Google needs for a rich result (or, for Organization and
 * WebSite, that AI answers lean on), by schema type.
 */
export const SCHEMA_REQUIRED: Record<string, string[]> = {
  Article: ["headline", "author", "datePublished", "image"],
  BlogPosting: ["headline", "author", "datePublished", "image"],
  NewsArticle: ["headline", "author", "datePublished", "image"],
  Product: ["name", "offers|review|aggregateRating"],
  FAQPage: ["mainEntity"],
  BreadcrumbList: ["itemListElement"],
  Organization: ["name", "url", "logo"],
  LocalBusiness: ["name", "address"],
  Course: ["name", "description", "provider"],
  Event: ["name", "startDate", "location"],
  VideoObject: ["name", "thumbnailUrl", "uploadDate"],
  Review: ["itemReviewed", "author", "reviewRating"],
  Recipe: ["name", "image"],
  WebSite: ["name", "url"],
};

/** Reads JSON-LD and microdata: the types used, blocks that fail to parse, and missing properties. */
export function readSchema(html: string): SchemaRead {
  const types = new Set<string>();
  const missing = new Set<string>();
  let invalid = 0;
  const visit = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    if (Array.isArray(obj["@graph"])) (obj["@graph"] as unknown[]).forEach(visit);
    const raw = obj["@type"];
    const list = (Array.isArray(raw) ? raw : raw ? [raw] : []).map((t) =>
      String(t).replace(/^https?:\/\/schema\.org\//, ""),
    );
    for (const t of list) {
      types.add(t);
      for (const need of SCHEMA_REQUIRED[t] ?? []) {
        const options = need.split("|");
        const has = options.some((k) => {
          const v = obj[k];
          return v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length);
        });
        if (!has) missing.add(`${t}: ${options.join(" or ")}`);
      }
    }
  };
  for (const m of html.matchAll(
    /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    const text = (m[1] ?? "").trim();
    if (!text) continue;
    try {
      visit(JSON.parse(text));
    } catch {
      invalid += 1;
    }
  }
  for (const m of html.matchAll(/\bitemtype\s*=\s*["']https?:\/\/schema\.org\/([A-Za-z]+)/gi))
    types.add(m[1]!);
  return { types: [...types].slice(0, 30), invalid, missing: [...missing].slice(0, 20) };
}

const SKIP_FILES =
  /\.(pdf|jpe?g|png|gif|webp|avif|svg|ico|mp4|mov|webm|mp3|wav|zip|rar|gz|docx?|xlsx?|pptx?|csv|txt|xml|json|js|css|woff2?|ttf|eot)$/i;

/** Reads the parts of a page the audit needs. Links come back absolute, without #. */
export function parsePage(html: string, pageUrl: string): ParsedPage {
  // Read the whole head, however long: some themes put large inline styles first.
  const headEnd = html.search(/<\/head\s*>|<body[\s>]/i);
  const head = headEnd > 0 ? html.slice(0, headEnd) : html.slice(0, 500_000);
  // The head is cut at </head> or <body; a script mentioning "<body" can cut it short,
  // so look in the whole page (outside SVG icons) when the head has no title.
  const titleIn = (text: string) => /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text)?.[1];
  const title = decodeEntities(
    titleIn(head) ?? titleIn(html.replace(/<svg[\s\S]*?<\/svg>/gi, " ")) ?? "",
  );
  let meta = "";
  let noindex = false;
  let canonical: string | null = null;
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = (attr(tag, "name") ?? "").toLowerCase();
    if (name === "description" && !meta) meta = decodeEntities(attr(tag, "content") ?? "");
    if ((name === "robots" || name === "googlebot") && /noindex/i.test(attr(tag, "content") ?? ""))
      noindex = true;
  }
  for (const tag of head.match(/<link\b[^>]*>/gi) ?? []) {
    if (/^canonical$/i.test(attr(tag, "rel") ?? "")) {
      const href = attr(tag, "href");
      if (href) {
        try {
          canonical = new URL(decodeEntities(href), pageUrl).href;
        } catch {
          /* ignore */
        }
      }
    }
  }
  const body = html.replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, " ");
  const links = new Set<string>();
  for (const tag of body.match(/<a\b[^>]*>/gi) ?? []) {
    const href = attr(tag, "href");
    if (!href || /^(#|mailto:|tel:|javascript:|data:)/i.test(href.trim())) continue;
    try {
      const u = new URL(decodeEntities(href), pageUrl);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      u.hash = "";
      links.add(u.href);
    } catch {
      /* ignore */
    }
  }
  // Pages not meant for search, recognised from the HTML: a paginated archive
  // links back to the page before it; shop cart, checkout and account pages
  // carry the shop's own body class.
  let skip: SkipReason | null = null;
  if ((head.match(/<link\b[^>]*>/gi) ?? []).some((t) => /^prev$/i.test(attr(t, "rel") ?? "")))
    skip = "pagination";
  const bodyClass = /<body\b[^>]*\bclass\s*=\s*["']([^"']*)["']/i.exec(html)?.[1] ?? "";
  if (/\bwoocommerce-(cart|checkout|account|order-received)\b/i.test(bodyClass)) skip = "utility";
  return { title, meta, noindex, canonical, links: [...links], schema: readSchema(html), skip };
}

/** The same site: one host, with or without www. */
export function sameSite(url: string, host: string): boolean {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "") === host;
  } catch {
    return false;
  }
}

export function crawlable(url: string): boolean {
  try {
    const u = new URL(url);
    return !SKIP_FILES.test(u.pathname) && !/\/(wp-admin|wp-json|feed)(\/|$)/i.test(u.pathname);
  } catch {
    return false;
  }
}

// ---------- robots.txt ----------

export type RobotsRules = { allow: string[]; disallow: string[] };

// ---------- crawling gently (8 December 2026) ----------

/** The longest pause between pages, however slow the site or its robots.txt asks. */
export const MAX_DELAY_MS = 3000;

/** The Crawl-delay robots.txt asks of all crawlers, in milliseconds, capped. */
export function crawlDelayMs(robots: string): number {
  let applies = false;
  let lastWasAgent = false;
  for (const raw of robots.split(/\r?\n/)) {
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(raw.replace(/#.*$/, "").trim());
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    if (key === "user-agent") {
      if (!lastWasAgent) applies = false;
      if (m[2]!.trim() === "*") applies = true;
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (applies && key === "crawl-delay") {
      const seconds = Number(m[2]);
      if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds * 1000, MAX_DELAY_MS);
    }
  }
  return 0;
}

export type Pace = {
  /** How many of the crawl's workers may fetch at once. */
  workers: number;
  delayMs: number;
  /** Average response time, smoothed. */
  avgMs: number;
  /** True once the crawl had to slow down for the site. */
  slowed: boolean;
};

export function startPace(maxWorkers: number, baseDelayMs: number, robotsDelayMs: number): Pace {
  return {
    // A site that asks for a delay gets one page at a time.
    workers: robotsDelayMs > 0 ? 1 : maxWorkers,
    delayMs: Math.max(baseDelayMs, robotsDelayMs),
    avgMs: 0,
    slowed: false,
  };
}

/**
 * Adjusts the pace after each page. A site that answers "too many requests" or
 * "unavailable", or slows past 3 seconds, gets one page at a time and twice the
 * pause; a site that is quick again gets its pace back, step by step, but never
 * faster than it started or than its robots.txt asks.
 */
export function nextPace(
  pace: Pace,
  ms: number,
  status: number,
  limits: { maxWorkers: number; baseDelayMs: number; robotsDelayMs: number },
): Pace {
  const avgMs = pace.avgMs === 0 ? ms : pace.avgMs * 0.8 + ms * 0.2;
  const strained = status === 429 || status === 503 || avgMs > 3000;
  if (strained)
    return {
      workers: 1,
      delayMs: Math.min(Math.max(pace.delayMs * 2, 1000), MAX_DELAY_MS),
      avgMs,
      slowed: true,
    };
  const floor = Math.max(limits.baseDelayMs, limits.robotsDelayMs);
  const ceiling = limits.robotsDelayMs > 0 ? 1 : limits.maxWorkers;
  if (avgMs < 1500 && (pace.delayMs > floor || pace.workers < ceiling))
    return {
      workers: Math.min(pace.workers + 1, ceiling),
      delayMs: Math.max(Math.round(pace.delayMs * 0.75), floor),
      avgMs,
      slowed: pace.slowed,
    };
  return { ...pace, avgMs };
}

/** Large crawls run one at a time, so two of them never compete for the server. */
export const LARGE_CRAWL_PAGES = 500;

/**
 * Can another crawl start now? At most two run together, only one of them
 * large, and none starts while the server's memory is already well used.
 */
export function canStartCrawl(
  running: { pageLimit: number }[],
  next: { pageLimit: number },
  heapUsedRatio: number,
  maxParallel = 2,
): boolean {
  if (running.length >= maxParallel) return false;
  if (heapUsedRatio > 0.6) return false;
  if (next.pageLimit > LARGE_CRAWL_PAGES && running.some((r) => r.pageLimit > LARGE_CRAWL_PAGES))
    return false;
  return true;
}

/** Time a crawl may take: about 0.3 seconds a page, between 12 minutes and an hour. */
export function crawlTimeBudgetMs(pageLimit: number): number {
  return Math.min(Math.max(pageLimit * 300, 12 * 60_000), 60 * 60_000);
}

/** Rules for all crawlers (User-agent: *). */
export function parseRobots(text: string): RobotsRules {
  const rules: RobotsRules = { allow: [], disallow: [] };
  let applies = false;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const value = m[2]!.trim();
    if (key === "user-agent") {
      if (!lastWasAgent) applies = false;
      if (value === "*") applies = true;
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!applies) continue;
    if (key === "disallow" && value) rules.disallow.push(value);
    if (key === "allow" && value) rules.allow.push(value);
  }
  return rules;
}

function matches(rule: string, path: string): boolean {
  const anchored = rule.endsWith("$");
  const body = (anchored ? rule.slice(0, -1) : rule)
    .split("*")
    .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`).test(path);
}

/** Longest matching rule wins; Allow wins a tie. */
export function robotsAllows(rules: RobotsRules, url: string): boolean {
  let path: string;
  try {
    const u = new URL(url);
    path = u.pathname + u.search;
  } catch {
    return false;
  }
  let best = -1;
  let allowed = true;
  for (const r of rules.disallow)
    if (matches(r, path) && r.length > best) {
      best = r.length;
      allowed = false;
    }
  for (const r of rules.allow)
    if (matches(r, path) && r.length >= best) {
      best = r.length;
      allowed = true;
    }
  return allowed;
}

// ---------- analysis (SOP Phase 2 and 3) ----------

export const LCP_LIMIT = 2.5;

const GROUPS: Record<
  IssueType,
  { severity: Severity; title: string; impact: string; steps: string[]; week: 1 | 2 | 3 }
> = {
  robots_blocked: {
    severity: "Critical",
    title: "robots.txt blocks the homepage",
    week: 1,
    impact:
      "Search engines are told not to crawl the site, so pages drop out of results and new pages are never found.",
    steps: [
      "Open robots.txt and remove the Disallow rule that covers the homepage (often Disallow: /).",
      "Keep blocks only for areas that should stay private, such as admin pages.",
      "Test the homepage in the URL Inspection tool in Search Console and request indexing.",
    ],
  },
  ai_search_blocked: {
    severity: "High",
    title: "robots.txt blocks AI search crawlers",
    week: 2,
    impact:
      "AI search tools such as ChatGPT search, Perplexity and Claude cannot read the site, so they cannot cite it or send visitors from their answers.",
    steps: [
      "Open robots.txt and find the User-agent groups named below.",
      "Remove the Disallow rules for the search and user crawlers you want to be cited by. Blocking training crawlers such as GPTBot is your choice and does not stop citations.",
      "Check the site again with the GEO page check.",
    ],
  },
  broken_page: {
    severity: "Critical",
    title: "Broken pages (404 and server errors)",
    week: 1,
    impact:
      "Visitors land on an error page, the value of links pointing at these addresses is lost, and Google wastes visits on dead ends instead of your real pages.",
    steps: [
      "Set up a 301 redirect from each broken address to the most relevant live page.",
      "Do not remove any page without first redirecting it.",
      'Update every internal link listed under "Linked from" to point straight at the live page, with descriptive anchor text.',
      "Check the Pages report in Search Console for any other not found addresses.",
    ],
  },
  missing_title: {
    severity: "High",
    title: "Missing or empty title tags",
    week: 1,
    impact:
      "Without a title Google writes its own, usually a weak one, and the page loses its strongest ranking and click signal.",
    steps: [
      "Write an SEO title that starts with or near the focus keyphrase.",
      "Keep it under 60 characters so it is not cut off in results.",
      "Make each title unique to its page.",
    ],
  },
  redirected_link: {
    severity: "High",
    title: "Internal links pointing at redirects",
    week: 2,
    impact:
      "Every redirect adds a step that slows Google down and loses a little of the link's value on the way to the page you want to rank.",
    steps: [
      'Update each internal link listed under "Linked from" to point at the final address shown.',
      "Use descriptive anchor text when you edit the link.",
      "Keep the redirect itself in place for visitors and outside links.",
    ],
  },
  missing_meta: {
    severity: "High",
    title: "Missing meta descriptions",
    week: 2,
    impact:
      "Google picks a random sentence from the page instead, which usually earns fewer clicks than a written description.",
    steps: [
      "Write a 120 to 156 character description for each page.",
      "Use the focus keyphrase once, state the value of the page, and close with a call to action matched to its search intent.",
      "Make every description unique.",
    ],
  },
  noindex_in_sitemap: {
    severity: "High",
    title: "Noindex pages listed in the sitemap",
    week: 2,
    impact:
      "The sitemap asks Google to index pages that also tell it not to. Either the page is wrongly hidden, or the sitemap is sending mixed signals.",
    steps: [
      "Decide for each page whether it should be in search results.",
      "If yes, remove the noindex setting. If no, remove it from the sitemap.",
      "Resubmit the sitemap in Search Console.",
    ],
  },
  slow_lcp: {
    severity: "High",
    title: "Largest Contentful Paint above 2.5 seconds",
    week: 3,
    impact:
      "LCP above 2.5 seconds is a confirmed ranking factor. Slow pages lose positions even when the content is strong, and more visitors leave before the page loads.",
    steps: [
      "Compress and optimise images, using WebP and the right size for each slot.",
      "Enable browser caching and serve the site through a cache or CDN.",
      "Reduce render blocking resources: defer scripts and inline only the critical CSS.",
      "Lazy load images below the fold, but never the main image at the top.",
    ],
  },
  duplicate_meta: {
    severity: "Medium",
    title: "Duplicate meta descriptions",
    week: 2,
    impact:
      "The same description on several pages lowers click through rate and signals low content quality.",
    steps: [
      "Rewrite each description so it matches that page's own search intent.",
      "Keep 120 to 156 characters, with the keyphrase used once.",
    ],
  },
  duplicate_title: {
    severity: "Medium",
    title: "Duplicate title tags",
    week: 2,
    impact:
      "Pages with the same title look like the same page to Google and can compete for the same keyphrase (cannibalisation).",
    steps: [
      "Give each page a unique title built around its own focus keyphrase.",
      "If two pages really cover the same topic, merge them and 301 redirect the weaker one.",
    ],
  },
  title_length: {
    severity: "Medium",
    title: "Titles longer than 60 characters",
    week: 2,
    impact: "Long titles are cut off in results, which can hide the reason to click.",
    steps: ["Shorten each title to under 60 characters, keeping the keyphrase near the start."],
  },
  schema_invalid: {
    severity: "High",
    title: "Structured data that does not parse",
    week: 2,
    impact:
      "A JSON-LD block with a syntax error is ignored completely, so Google and AI answers lose the facts it was meant to give them (who you are, prices, authors, questions).",
    steps: [
      "Paste the page address into Google's Rich Results Test (search.google.com/test/rich-results) to see the error.",
      "Fix the JSON: usually a missing comma or quote, or a stray character added by a plugin.",
      "If an SEO plugin writes the schema, update the plugin or clear the field that breaks it.",
    ],
  },
  schema_incomplete: {
    severity: "Medium",
    title: "Structured data missing required properties",
    week: 2,
    impact:
      "Without its required properties, a schema type cannot earn a rich result, and AI answers have less to quote (for example an Article with no author or date).",
    steps: [
      "Add the missing properties listed for each page, in your SEO plugin's schema settings or the page's JSON-LD.",
      "For articles, name a real author and the published date; for products, add the offer with price.",
      "Check the page again in Google's Rich Results Test.",
    ],
  },
  schema_missing: {
    severity: "Medium",
    title: "Pages with no structured data",
    week: 3,
    impact:
      "Structured data tells search engines and AI assistants exactly what a page is and who stands behind it. Pages without it compete for rich results and AI Overview citations with less to show.",
    steps: [
      "Homepage: add Organization (name, url, logo, sameAs links to your profiles) and WebSite.",
      "Articles: add Article or BlogPosting with headline, author, datePublished and image.",
      "Add FAQPage where a page answers questions, and BreadcrumbList on deeper pages.",
      "Most SEO plugins (Yoast, Rank Math) add these once their schema settings are filled in.",
    ],
  },
  meta_length: {
    severity: "Medium",
    title: "Meta descriptions outside 120 to 156 characters",
    week: 2,
    impact:
      "Short descriptions waste space in results; long ones are cut off before the call to action.",
    steps: ["Rewrite each description to 120 to 156 characters, ending with a call to action."],
  },
};

export const ISSUE_ORDER: IssueType[] = [
  "robots_blocked",
  "ai_search_blocked",
  "broken_page",
  "missing_title",
  "redirected_link",
  "missing_meta",
  "noindex_in_sitemap",
  "slow_lcp",
  "duplicate_meta",
  "duplicate_title",
  "title_length",
  "meta_length",
  "schema_invalid",
  "schema_incomplete",
  "schema_missing",
];

const SEVERITY_RANK: Record<Severity, number> = { Critical: 0, High: 1, Medium: 2 };

function statusText(p: CrawledPage): string {
  if (!p.status) return `Could not be loaded: ${p.error ?? "the server did not respond"}`;
  if (p.status === 404) return "404 Not Found";
  if (p.status === 410) return "410 Gone";
  return `HTTP ${p.status}`;
}

export function analyseCrawl(input: {
  pages: CrawledPage[];
  homeUrl: string;
  homeBlocked: boolean;
  limitReached: boolean;
  stopReason?: "pages" | "time";
  slowed?: boolean;
  robotsNote: string;
  sitemapPages: number;
  speed: SpeedResult[];
  speedCheckedAt: string | null;
  speedNote: string;
  cannibalisation: AuditResult["cannibalisation"];
  /** AI search and user crawlers blocked from the homepage, and whether llms.txt exists. */
  ai?: { blocked: string[]; llmsTxt: boolean | null };
}): AuditResult {
  const issues: Issue[] = [];
  const byUrl = new Map(input.pages.map((p) => [p.url, p]));
  const live = input.pages.filter((p) => p.status >= 200 && p.status < 300 && p.html && !p.noindex);
  const add = (type: IssueType, url: string, detail: string, linkedFrom?: string[]) => {
    const severity =
      type === "missing_title" && url === input.homeUrl ? "Critical" : GROUPS[type].severity;
    issues.push({ type, severity, url, detail, ...(linkedFrom?.length ? { linkedFrom } : {}) });
  };

  if (input.homeBlocked)
    add("robots_blocked", input.homeUrl, "Disallowed for all crawlers in robots.txt.");
  else if (input.ai?.blocked.length)
    add(
      "ai_search_blocked",
      input.homeUrl,
      `Blocked in robots.txt: ${input.ai.blocked.join(", ")}.`,
    );

  for (const p of input.pages) {
    const broken = p.status === 0 || p.status >= 400;
    if (broken && (p.inlinks > 0 || p.inSitemap)) {
      const where = [
        p.inSitemap ? "Listed in the sitemap." : "",
        p.inlinks
          ? `${p.inlinks} internal link${p.inlinks === 1 ? " points" : "s point"} here.`
          : "",
      ]
        .filter(Boolean)
        .join(" ");
      add("broken_page", p.url, `${statusText(p)}. ${where}`, p.linkedFrom);
    }
    if (p.status >= 300 && p.status < 400 && p.inlinks > 0) {
      let final = p.redirectTo ?? "";
      // Follow the chain through pages we crawled.
      for (let hops = 0; hops < 5; hops++) {
        const next = byUrl.get(final);
        if (!next?.redirectTo) break;
        final = next.redirectTo;
      }
      add("redirected_link", p.url, `Redirects (${p.status}) to ${final}`, p.linkedFrom);
    }
    if (p.noindex && p.inSitemap && p.status >= 200 && p.status < 300)
      add("noindex_in_sitemap", p.url, "Has a noindex setting but is listed in the sitemap.");
  }

  const titles = new Map<string, string[]>();
  const metas = new Map<string, string[]>();
  let schemaPages = 0;
  let withSchema = 0;
  const schemaTypes: Record<string, number> = {};
  for (const p of live) {
    // A page whose canonical points elsewhere is a copy; the original is checked instead.
    if (p.canonical && p.canonical !== p.url && byUrl.has(p.canonical)) continue;
    const title = p.title ?? "";
    const meta = p.meta ?? "";
    if (!title) add("missing_title", p.url, "No title tag, or it is empty.");
    else {
      if (title.length > 60) add("title_length", p.url, `${title.length} characters: "${title}"`);
      titles.set(title.toLowerCase(), [...(titles.get(title.toLowerCase()) ?? []), p.url]);
    }
    if (p.schemaTypes !== undefined) {
      schemaPages += 1;
      if (p.schemaTypes.length) withSchema += 1;
      for (const t of p.schemaTypes) schemaTypes[t] = (schemaTypes[t] ?? 0) + 1;
      if (p.schemaInvalid)
        add(
          "schema_invalid",
          p.url,
          `${p.schemaInvalid} JSON-LD block${p.schemaInvalid === 1 ? " does" : "s do"} not parse.`,
        );
      if (p.schemaMissing?.length)
        add("schema_incomplete", p.url, `Missing ${p.schemaMissing.join("; ")}.`);
      if (!p.schemaTypes.length && !p.schemaInvalid)
        add(
          "schema_missing",
          p.url,
          p.url === input.homeUrl
            ? "Homepage has no structured data: add Organization and WebSite."
            : "No structured data on this page.",
        );
      else if (
        p.url === input.homeUrl &&
        !p.schemaTypes.some((t) => /Organization|LocalBusiness|Corporation|Person/.test(t))
      )
        add("schema_incomplete", p.url, "Homepage has no Organization (who is behind the site).");
    }
    if (!meta) add("missing_meta", p.url, "No meta description, or it is empty.");
    else {
      if (meta.length < 120 || meta.length > 156)
        add("meta_length", p.url, `${meta.length} characters.`);
      metas.set(meta.toLowerCase(), [...(metas.get(meta.toLowerCase()) ?? []), p.url]);
    }
  }
  for (const [title, urls] of titles)
    if (urls.length > 1)
      for (const u of urls)
        add(
          "duplicate_title",
          u,
          `Same title on ${urls.length} pages: "${byUrl.get(u)?.title ?? title}"`,
          urls.filter((x) => x !== u),
        );
  for (const [, urls] of metas)
    if (urls.length > 1)
      for (const u of urls)
        add(
          "duplicate_meta",
          u,
          `Same description on ${urls.length} pages.`,
          urls.filter((x) => x !== u),
        );

  issues.push(...speedIssues(input.speed));

  const groups = groupIssues(issues);
  const counts: Record<Severity, number> = { Critical: 0, High: 0, Medium: 0 };
  for (const i of issues) counts[i.severity] += 1;

  return {
    summary: {
      pagesCrawled: input.pages.length,
      htmlPages: input.pages.filter((p) => p.html).length,
      limitReached: input.limitReached,
      ...(input.limitReached && input.stopReason ? { stopReason: input.stopReason } : {}),
      ...(input.slowed ? { slowed: true } : {}),
      robotsNote: input.robotsNote,
      sitemapPages: input.sitemapPages,
      counts,
      ...(input.ai ? { ai: input.ai } : {}),
      ...(schemaPages ? { schema: { pages: schemaPages, withSchema, types: schemaTypes } } : {}),
    },
    groups,
    speed: input.speed,
    speedCheckedAt: input.speedCheckedAt,
    speedNote: input.speedNote,
    cannibalisation: input.cannibalisation,
    skipHints: Object.fromEntries(
      input.pages.filter((p) => p.skip).map((p) => [p.url, p.skip as SkipReason]),
    ),
  };
}

function speedIssues(speed: SpeedResult[]): Issue[] {
  return speed
    .filter((s) => s.lcp !== null && s.lcp > LCP_LIMIT)
    .map((s) => ({
      type: "slow_lcp" as const,
      severity: GROUPS.slow_lcp.severity,
      url: s.url,
      detail: `LCP ${s.lcp!.toFixed(1)} s (${s.source === "field" ? "real visitors, last 28 days" : "lab test"}).`,
    }));
}

function groupIssues(issues: Issue[]): IssueGroup[] {
  return ISSUE_ORDER.map((type) => {
    const list = issues.filter((i) => i.type === type);
    const g = GROUPS[type];
    const severity = list.some((i) => i.severity === "Critical") ? "Critical" : g.severity;
    return {
      type,
      severity,
      title: g.title,
      impact: g.impact,
      steps: g.steps,
      week: severity === "Critical" ? 1 : g.week,
      issues: list,
    };
  })
    .filter((g) => g.issues.length > 0)
    .sort(
      (a, b) =>
        SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
        ISSUE_ORDER.indexOf(a.type) - ISSUE_ORDER.indexOf(b.type),
    );
}

/**
 * Puts new page speed results into a finished audit, for speed checks that
 * waited for the next day's PageSpeed allowance. Everything else is kept.
 */
export function withSpeed(
  result: AuditResult,
  speed: SpeedResult[],
  speedCheckedAt: string | null,
  speedNote: string,
): AuditResult {
  const base = result.allIssues ?? result.groups.flatMap((g) => g.issues);
  const issues = [...base.filter((i) => i.type !== "slow_lcp"), ...speedIssues(speed)];
  return applySkips(
    { ...result, allIssues: issues, speed, speedCheckedAt, speedNote },
    result.summary.skipped?.patterns ?? [],
  );
}

// ---------- pages not meant for search (8 December 2026) ----------

export type SkipReason = "pagination" | "utility" | "yours";

/**
 * First parts of an address that belong to shop, account and course admin
 * pages: carts, checkouts, accounts, wishlists, logins and certificates. A
 * WordPress copy with a number (cart-2, checkout-3) counts too.
 */
const UTILITY_SEGMENTS = new Set([
  "cart",
  "basket",
  "checkout",
  "my-account",
  "myaccount",
  "account",
  "wishlist",
  "favourites",
  "favorites",
  "dashboard",
  "customer-dashboard",
  "user-dashboard",
  "login",
  "log-in",
  "signin",
  "sign-in",
  "logout",
  "register",
  "registration",
  "signup",
  "sign-up",
  "lost-password",
  "reset-password",
  "password-reset",
  "forgot-password",
  "order-received",
  "order-confirmation",
  "order-tracking",
  "track-order",
  "thank-you",
  "thankyou",
  "certificates",
  "certificate",
  "wp-login.php",
  "wp-admin",
]);

function pathOf(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + u.search;
  } catch {
    return url;
  }
}

/** Why an address is not meant for search, from the address alone, or null. */
export function builtInSkip(url: string): SkipReason | null {
  const path = pathOf(url).toLowerCase();
  if (/\/page\/\d+\/?(\?|$)/.test(path) || /\/comment-page-\d+\/?$/.test(path)) return "pagination";
  if (/[?&](paged|page)=\d+/.test(path)) return "pagination";
  const first = path.split("?")[0]!.split("/").filter(Boolean)[0] ?? "";
  if (UTILITY_SEGMENTS.has(first.replace(/-\d+$/, ""))) return "utility";
  if (/[?&]add-to-cart=/.test(path)) return "utility";
  if (/\/(feed|embed)\/?$/.test(path.split("?")[0]!)) return "utility";
  return null;
}

/** Does a skip pattern (an address path, * for any text) match this address? */
export function matchesSkip(pattern: string, url: string): boolean {
  const path = pathOf(url);
  const p = pattern.trim();
  if (!p.startsWith("/")) return false;
  const re = new RegExp(
    "^" +
      p
        .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
        .replace(/\*/g, ".*")
        .replace(/\/$/, "") +
      "/?$",
    "i",
  );
  if (re.test(path) || re.test(path.split("?")[0]!)) return true;
  // "/cart-*" also covers "/cart/" itself, so one choice skips a page and its numbered copies.
  return p.endsWith("-*") ? matchesSkip(p.slice(0, -2) + "/", url) : false;
}

/** Patterns a user can choose for an address: just this page, and the pages like it. */
export function skipChoices(url: string): { exact: string; like: string | null } {
  const path = pathOf(url).split("?")[0]!;
  const parts = path.split("/").filter(Boolean);
  let like: string | null = null;
  if (/\/page\/\d+\/?$/.test(path)) like = path.replace(/page\/\d+\/?$/, "page/*");
  else if (parts.length === 1 && /-\d+$/.test(parts[0]!))
    like = `/${parts[0]!.replace(/-\d+$/, "")}-*`;
  else if (parts.length >= 2) like = `/${parts.slice(0, -1).join("/")}/*`;
  return { exact: path || "/", like: like && like !== path ? like : null };
}

/** A pattern that would hide the whole site, or nothing useful, is refused. */
export function validSkipPattern(pattern: string): boolean {
  const p = pattern.trim();
  if (!p.startsWith("/") || p.length > 200 || /\s/.test(p)) return false;
  return p.replace(/[/*]/g, "").length > 0;
}

/**
 * Leaves pages not meant for search out of an audit: paginated archives, shop,
 * account and certificate pages, and the patterns the user marked. Duplicates
 * that only matched such pages go, and a broken or redirected link that only
 * those pages carry goes too. Works from every issue found, so a skip can be
 * undone, and can run again on a stored audit.
 */
export function applySkips(result: AuditResult, patterns: string[]): AuditResult {
  const base = result.allIssues ?? result.groups.flatMap((g) => g.issues);
  const hints = result.skipHints ?? {};
  const reasons = new Map<string, SkipReason | null>();
  const reason = (url: string): SkipReason | null => {
    if (!reasons.has(url))
      reasons.set(
        url,
        patterns.some((p) => matchesSkip(p, url)) ? "yours" : (hints[url] ?? builtInSkip(url)),
      );
    return reasons.get(url)!;
  };
  const skipped = new Map<string, SkipReason>();
  const kept: Issue[] = [];
  for (const i of base) {
    if (i.type === "robots_blocked" || i.type === "ai_search_blocked") {
      kept.push(i);
      continue;
    }
    if (i.type === "broken_page" || i.type === "redirected_link") {
      const from = i.linkedFrom ?? [];
      const real = from.filter((u) => !reason(u));
      const total = Number(/(\d+) internal links? points?/.exec(i.detail)?.[1] ?? from.length);
      const onlySkipped =
        from.length > 0 && real.length === 0 && total <= from.length && !/sitemap/i.test(i.detail);
      for (const u of from) {
        const r = reason(u);
        if (r) skipped.set(u, r);
      }
      if (onlySkipped) continue;
      kept.push(real.length === from.length ? i : { ...i, linkedFrom: real });
      continue;
    }
    const own = reason(i.url);
    if (own) {
      skipped.set(i.url, own);
      continue;
    }
    if (i.type === "duplicate_title" || i.type === "duplicate_meta") {
      const others = (i.linkedFrom ?? []).filter((u) => !reason(u));
      if (!others.length) continue;
      if (others.length !== (i.linkedFrom ?? []).length) {
        kept.push({
          ...i,
          linkedFrom: others,
          detail: i.detail.replace(/on \d+ pages/, `on ${others.length + 1} pages`),
        });
        continue;
      }
    }
    kept.push(i);
  }
  const counts: Record<Severity, number> = { Critical: 0, High: 0, Medium: 0 };
  for (const i of kept) counts[i.severity] += 1;
  const by = (r: SkipReason) => [...skipped.values()].filter((v) => v === r).length;
  return {
    ...result,
    allIssues: base,
    groups: groupIssues(kept),
    summary: {
      ...result.summary,
      counts,
      skipped: {
        pagination: by("pagination"),
        utility: by("utility"),
        yours: by("yours"),
        patterns,
      },
    },
  };
}

/** SOP Phase 4: the weekly fix schedule. */
export function actionPlan(
  result: AuditResult,
): Array<{ week: string; action: string; addresses: string }> {
  const label = (g: IssueGroup) => `${g.title} (${g.issues.length})`;
  const w1 = result.groups.filter((g) => g.week === 1);
  const w2 = result.groups.filter((g) => g.week === 2);
  const w3 = result.groups.filter((g) => g.week === 3);
  return [
    {
      week: "Week 1",
      action: w1.length ? "Resolve all Critical errors first." : "No Critical errors found.",
      addresses: w1.map(label).join(", "),
    },
    {
      week: "Week 2",
      action: w2.length
        ? "Resolve the High priority errors, then the Medium ones."
        : "No High or Medium errors to fix.",
      addresses: [
        ...w2.map(label),
        ...(result.cannibalisation?.count
          ? [
              `Keyphrase cannibalisation (${result.cannibalisation.count}), see the Cannibalisation tab`,
            ]
          : []),
      ].join(", "),
    },
    {
      week: "Week 3",
      action: w3.length
        ? "Address Core Web Vitals and page speed."
        : "Page speed is within the limits on the pages checked.",
      addresses: w3.map(label).join(", "),
    },
    {
      week: "Week 4",
      action:
        "Run a new crawl to confirm every error is fixed, then resubmit the sitemap in Search Console.",
      addresses: "All",
    },
  ];
}

export const ERROR_LOG_COLUMNS = [
  "Error type",
  "URL",
  "Severity",
  "Finding",
  "Linked from",
  "Recommended fix",
];

export function errorLogRows(result: AuditResult): string[][] {
  return result.groups.flatMap((g) =>
    g.issues.map((i) => [
      g.title,
      i.url,
      i.severity,
      i.detail,
      (i.linkedFrom ?? []).join(" "),
      g.steps[0] ?? "",
    ]),
  );
}
