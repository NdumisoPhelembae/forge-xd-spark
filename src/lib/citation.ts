// Citation Readiness Assessment (ForgeXD GEO Framework, section 6). Nine
// components across three levels, each Weak, Developing or Strong, measured
// from the site wherever possible: the homepage and the top pages are run
// through the GEO page check, brand parsability is read from the homepage and
// platform presence from the profile links on it. A short questionnaire covers
// only what cannot be crawled. Two access checks come first, because nothing
// else matters if AI assistants cannot read the site. The score is always
// worked out here, on the server too, so it cannot be edited.
// Rules: docs/seo-tool-build-guide.md, section 2.11.
import {
  analyseGeo,
  descriptionOf,
  meta,
  overlap,
  ratingFor,
  type GeoCheckItem,
  type Rating,
} from "./geo-check";
import { crawlerAccess, type AccessInput } from "./ai-access";

export type LevelId = "level1" | "level2" | "level3";

export type ComponentId =
  | "parsability"
  | "consistency"
  | "claims"
  | "pillars"
  | "proof"
  | "structure"
  | "platforms"
  | "corroboration"
  | "community";

export const PLATFORMS = [
  { id: "linkedin", label: "LinkedIn", hosts: ["linkedin.com"] },
  { id: "youtube", label: "YouTube", hosts: ["youtube.com", "youtu.be"] },
  { id: "reddit", label: "Reddit", hosts: ["reddit.com"] },
  { id: "x", label: "X (Twitter)", hosts: ["x.com", "twitter.com"] },
  { id: "facebook", label: "Facebook", hosts: ["facebook.com", "fb.com"] },
  { id: "instagram", label: "Instagram", hosts: ["instagram.com"] },
  { id: "tiktok", label: "TikTok", hosts: ["tiktok.com"] },
  { id: "industry", label: "Industry directories and publications", hosts: [] },
] as const;
export type PlatformId = (typeof PLATFORMS)[number]["id"];
export type PlatformLevel = "none" | "listed" | "active";

export type Cadence = "none" | "some" | "all";

export type CitationAnswers = {
  parsability: Rating | null;
  descriptions: Array<{ platform: string; text: string }>;
  pillars: string[];
  cadence: Cadence | null;
  proof: Rating | null;
  platforms: Record<PlatformId, PlatformLevel>;
  corroboration: Rating | null;
  community: Rating | null;
};

/** What the browser read from one page. */
export type PageScan = {
  url: string;
  kind: "home" | "article";
  title: string;
  claims: Rating;
  structure: Rating[]; // answer first, summary list, question headings, closing anchor
  /** Whether the text is in the HTML, for assistants that do not run JavaScript. */
  readable: Rating;
  /** The GEO page check score for this page. */
  score: number;
};

/** What the homepage says about the brand, for parsability, consistency and platforms. */
export type HomeScan = {
  h1: string;
  opening: string;
  descriptions: Array<{ source: string; text: string }>;
  /** Profiles the site links to or lists in its schema. */
  profiles: Array<{ platform: PlatformId; url: string }>;
};

/** Where a component's rating came from: the site itself, the user's answers, or both. */
export type Source = "measured" | "answers" | "both";

export type ComponentResult = {
  id: ComponentId;
  level: LevelId;
  label: string;
  rating: Rating;
  found: string;
  action: string | null;
  evidence?: string[];
  source?: Source;
};

export type CitationResult = {
  score: number;
  rating: Rating;
  levels: Array<{ id: LevelId; label: string; rating: Rating; components: ComponentResult[] }>;
  diagnosis: string;
  priorities: ComponentId[];
  pages: Array<{ url: string; kind: "home" | "article"; title: string; score?: number }>;
  /** Checked before the nine components: can AI assistants read the site at all? */
  gates?: { crawlers: GeoCheckItem | null; javascript: GeoCheckItem };
  /** How many of the nine components were measured from the site. */
  measured?: number;
};

export const LEVELS: Array<{ id: LevelId; label: string }> = [
  { id: "level1", label: "Level 1: AI Identity and Clarity" },
  { id: "level2", label: "Level 2: Topical Authority" },
  { id: "level3", label: "Level 3: Earned Presence" },
];

/** The framework's own wording for each rating, used as the questionnaire options. */
export const DESCRIPTORS: Record<
  ComponentId,
  { label: string; level: LevelId; weak: string; developing: string; strong: string }
> = {
  parsability: {
    label: "Brand Parsability",
    level: "level1",
    weak: "Homepage relies on jargon or abstract language",
    developing: "Homepage is mostly clear with some vague elements",
    strong: "Homepage answers who, what, and for whom plainly",
  },
  consistency: {
    label: "Description Consistency",
    level: "level1",
    weak: "Significant inconsistencies across platforms",
    developing: "Minor inconsistencies in secondary platforms",
    strong: "Consistent core description across all platforms",
  },
  claims: {
    label: "Specific Verifiable Claims",
    level: "level1",
    weak: "No specific claims present",
    developing: "Some specific claims, inconsistently applied",
    strong: "Multiple specific, verifiable claims prominently placed",
  },
  pillars: {
    label: "Pillar Definition",
    level: "level2",
    weak: "No defined content pillars",
    developing: "Pillars defined but not consistently executed",
    strong: "3 to 4 clearly defined pillars with consistent content",
  },
  proof: {
    label: "Proprietary Proof",
    level: "level2",
    weak: "Content is entirely generic",
    developing: "Some content includes original perspective",
    strong: "Most content includes named methodology, data, or outcomes",
  },
  structure: {
    label: "Citation Structure",
    level: "level2",
    weak: "Content is not structured for AI extraction",
    developing: "Some articles use citation friendly structure",
    strong: "Consistent use of answer first structure and clear attribution",
  },
  platforms: {
    label: "Platform Authority",
    level: "level3",
    weak: "No meaningful presence on priority platforms",
    developing: "Presence on 1 to 2 platforms, inconsistent activity",
    strong: "Active, substantive presence on 3 or more priority platforms",
  },
  corroboration: {
    label: "External Corroboration",
    level: "level3",
    weak: "No external mentions or earned media",
    developing: "Occasional mentions, low authority sources",
    strong: "Regular mentions across credible, AI crawled platforms",
  },
  community: {
    label: "Community Validation",
    level: "level3",
    weak: "No community engagement",
    developing: "Sporadic participation in relevant communities",
    strong: "Consistent, substantive community contribution",
  },
};

const ACTIONS: Record<ComponentId, string> = {
  parsability:
    "Rewrite the homepage opening so the first two sentences say plainly who you are, what you do and who it is for. Swap abstract phrases for the words your customers use.",
  consistency:
    "Write one core description of the brand and use it, word for word or close to it, on your homepage meta description, social profiles, directory listings and author bios.",
  claims:
    "Replace general statements with specific, checkable facts: numbers, dates, named methods and real results, and say where each figure comes from.",
  pillars:
    "Choose 3 to 4 content pillars that match what you sell, then publish on each one every month. The GEO Playbook cadence is one pillar article a week.",
  proof:
    "Give every article something only you can say: a named method, your own data, or a real client or student outcome.",
  structure:
    "Use the citation structure on every article: an answer in the first 150 words, a summary list near the top, question or answer headings, and a closing section that names the brand.",
  platforms:
    "Build an active presence on at least 3 priority platforms: LinkedIn, YouTube, Reddit and the directories and publications in your industry. A profile with no posts does not count.",
  corroboration:
    "Earn mentions on sites you do not own: guest articles on industry platforms, podcast appearances, being quoted by journalists, and listings in relevant directories.",
  community:
    "Join the conversations your audience is already having and answer helpfully and regularly. Promotion does not count; useful, sustained participation does.",
};

const POINTS: Record<Rating, number> = { weak: 0, developing: 1, strong: 2 };
const MAX_ARTICLES = 5;
const MAX_DESCRIPTIONS = 4;
const MAX_PILLARS = 6;

function averageRating(list: Rating[]): Rating {
  if (!list.length) return "weak";
  const pct = (list.reduce((sum, r) => sum + POINTS[r], 0) / (list.length * 2)) * 100;
  return ratingFor(pct);
}

function clip(text: string, max = 200): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max).trimEnd()}…` : t;
}

// ---------- browser side: reading the pages ----------

function schemaDescriptions(doc: Document): string[] {
  const out: string[] = [];
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    const o = node as Record<string, unknown>;
    const type = ([] as unknown[]).concat(o["@type"] ?? []).map(String);
    if (
      type.some((t) => /Organization|LocalBusiness|WebSite|Corporation|ProfessionalService/.test(t))
    ) {
      if (typeof o["description"] === "string" && o["description"].trim())
        out.push(o["description"].trim());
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
  return out;
}

/** Profile links in the schema (sameAs) and anywhere on the homepage. */
export function profileLinks(doc: Document): HomeScan["profiles"] {
  const urls: string[] = [];
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    const o = node as Record<string, unknown>;
    for (const v of ([] as unknown[]).concat(o["sameAs"] ?? []))
      if (typeof v === "string") urls.push(v);
    if (o["@graph"]) visit(o["@graph"]);
  };
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    try {
      visit(JSON.parse(s.textContent ?? ""));
    } catch {
      /* ignore broken schema */
    }
  });
  doc.querySelectorAll("a[href]").forEach((a) => urls.push(a.getAttribute("href") ?? ""));
  const out: HomeScan["profiles"] = [];
  for (const raw of urls) {
    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      continue;
    }
    // Share buttons are not profiles.
    if (/share|sharer|intent\/|\/dialog\//i.test(u.pathname + u.search)) continue;
    if (u.pathname.replace(/\/+$/, "") === "") continue;
    const host = u.hostname.toLowerCase().replace(/^(www|m|mobile)\./, "");
    const p = PLATFORMS.find((x) => x.hosts.some((h) => host === h || host.endsWith(`.${h}`)));
    if (p && !out.some((o) => o.platform === p.id))
      out.push({ platform: p.id, url: u.href.slice(0, 300) });
  }
  return out;
}

export function scanHome(doc: Document): HomeScan {
  const h1 = (doc.querySelector("h1")?.textContent ?? "").replace(/\s+/g, " ").trim();
  const body = doc.body?.cloneNode(true) as HTMLElement | undefined;
  body
    ?.querySelectorAll("script, style, noscript, template, nav, header, footer, form")
    .forEach((el) => el.remove());
  const paragraphs = [...(body?.querySelectorAll("p") ?? [])]
    .map((p) => (p.textContent ?? "").replace(/\s+/g, " ").trim())
    .filter((t) => t.split(" ").length >= 6);
  const opening = paragraphs.join(" ").split(" ").slice(0, 60).join(" ");
  const descriptions: HomeScan["descriptions"] = [];
  const add = (source: string, text: string | null) => {
    if (text && !descriptions.some((d) => d.text === text)) descriptions.push({ source, text });
  };
  add("Homepage meta description", descriptionOf(doc));
  add("Homepage social sharing description", meta(doc, "og:description") || null);
  schemaDescriptions(doc).forEach((d) => add("Homepage schema description", d));
  return {
    h1: clip(h1, 200),
    opening: clip(opening, 500),
    descriptions: descriptions.slice(0, 4),
    profiles: profileLinks(doc),
  };
}

export function scanPage(doc: Document, url: string, kind: "home" | "article"): PageScan {
  const geo = analyseGeo(doc, url);
  const level1 = geo.groups.find((g) => g.id === "level1")?.checks ?? [];
  const level2 = geo.groups.find((g) => g.id === "level2")?.checks ?? [];
  const reach = geo.groups.find((g) => g.id === "access")?.checks ?? [];
  return {
    url,
    kind,
    title: clip(geo.title, 200),
    claims: level1.find((c) => c.id === "specific-claims")?.rating ?? "weak",
    structure: level2.map((c) => c.rating),
    readable: reach.find((c) => c.id === "no-javascript")?.rating ?? "strong",
    score: geo.score,
  };
}

// ---------- shared: cleaning and scoring ----------

const isRating = (v: unknown): v is Rating => v === "weak" || v === "developing" || v === "strong";
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function emptyAnswers(): CitationAnswers {
  return {
    parsability: null,
    descriptions: [],
    pillars: [],
    cadence: null,
    proof: null,
    platforms: {
      linkedin: "none",
      youtube: "none",
      reddit: "none",
      x: "none",
      facebook: "none",
      instagram: "none",
      tiktok: "none",
      industry: "none",
    },
    corroboration: null,
    community: null,
  };
}

export function cleanAnswers(input: unknown): CitationAnswers {
  const a = (input ?? {}) as Record<string, unknown>;
  const out = emptyAnswers();
  if (isRating(a["parsability"])) out.parsability = a["parsability"];
  if (isRating(a["proof"])) out.proof = a["proof"];
  if (isRating(a["corroboration"])) out.corroboration = a["corroboration"];
  if (isRating(a["community"])) out.community = a["community"];
  if (a["cadence"] === "none" || a["cadence"] === "some" || a["cadence"] === "all")
    out.cadence = a["cadence"];
  if (Array.isArray(a["descriptions"])) {
    out.descriptions = (a["descriptions"] as Array<Record<string, unknown>>)
      .map((d) => ({ platform: str(d?.["platform"], 60), text: str(d?.["text"], 600) }))
      .filter((d) => d.text)
      .slice(0, MAX_DESCRIPTIONS);
  }
  if (Array.isArray(a["pillars"])) {
    out.pillars = (a["pillars"] as unknown[])
      .map((p) => str(p, 80))
      .filter(Boolean)
      .slice(0, MAX_PILLARS);
  }
  const p = (a["platforms"] ?? {}) as Record<string, unknown>;
  for (const { id } of PLATFORMS) {
    const v = p[id];
    if (v === "none" || v === "listed" || v === "active") out.platforms[id] = v;
  }
  return out;
}

export function cleanPages(input: unknown): PageScan[] {
  if (!Array.isArray(input)) return [];
  const pages: PageScan[] = [];
  for (const raw of input.slice(0, MAX_ARTICLES + 1) as Array<Record<string, unknown>>) {
    if (!raw || !isRating(raw["claims"]) || !Array.isArray(raw["structure"])) continue;
    const structure = (raw["structure"] as unknown[]).filter(isRating).slice(0, 4);
    pages.push({
      url: str(raw["url"], 2048),
      kind: raw["kind"] === "home" ? "home" : "article",
      title: str(raw["title"], 200),
      claims: raw["claims"],
      structure,
      readable: isRating(raw["readable"]) ? raw["readable"] : "strong",
      score:
        typeof raw["score"] === "number" ? Math.max(0, Math.min(100, Math.round(raw["score"]))) : 0,
    });
  }
  return pages;
}

export function cleanHome(input: unknown): HomeScan {
  const h = (input ?? {}) as Record<string, unknown>;
  const descriptions = Array.isArray(h["descriptions"])
    ? (h["descriptions"] as Array<Record<string, unknown>>)
        .map((d) => ({ source: str(d?.["source"], 60), text: str(d?.["text"], 600) }))
        .filter((d) => d.text)
        .slice(0, 4)
    : [];
  const profiles = Array.isArray(h["profiles"])
    ? (h["profiles"] as Array<Record<string, unknown>>)
        .filter((p) => PLATFORMS.some((x) => x.id === p?.["platform"]))
        .map((p) => ({ platform: p["platform"] as PlatformId, url: str(p["url"], 300) }))
        .slice(0, PLATFORMS.length)
    : [];
  return { h1: str(h["h1"], 200), opening: str(h["opening"], 500), descriptions, profiles };
}

function fromAnswer(id: ComponentId, answer: Rating | null): ComponentResult {
  const d = DESCRIPTORS[id];
  if (!answer) {
    return {
      id,
      level: d.level,
      label: d.label,
      rating: "weak",
      found: "Not answered yet, so counted as Weak.",
      action: ACTIONS[id],
      source: "answers",
    };
  }
  return {
    id,
    level: d.level,
    label: d.label,
    rating: answer,
    found: `You rated this: ${d[answer]}.`,
    action: answer === "strong" ? null : ACTIONS[id],
    source: "answers",
  };
}

function component(
  id: ComponentId,
  rating: Rating,
  found: string,
  evidence?: string[],
  source: Source = "measured",
): ComponentResult {
  const d = DESCRIPTORS[id];
  return {
    id,
    level: d.level,
    label: d.label,
    rating,
    found,
    action: rating === "strong" ? null : ACTIONS[id],
    ...(evidence?.length ? { evidence } : {}),
    source,
  };
}

const JARGON =
  /\b(innovative|innovation|solutions?|synerg\w*|empower\w*|next[ -]?gen\w*|cutting[ -]edge|world[ -]class|best[ -]in[ -]class|leverag\w*|unlock\w*|transform\w*|seamless\w*|holistic|disrupt\w*|ecosystems?|paradigm|elevat\w*|reimagin\w*|bespoke)\b/gi;
const AUDIENCE =
  /\b(for|helps?|helping|built for|made for|designed for|serving|we work with)\s+([a-z]+)/i;

/**
 * Brand Parsability, read from the homepage: does the opening say plainly what
 * the brand does and who it is for, in the customer's words?
 */
export function parsability(home: HomeScan): ComponentResult {
  const opening = [home.h1, home.opening].filter(Boolean).join(". ");
  const first = opening
    .split(/(?<=[.!?])\s+/)
    .slice(0, 3)
    .join(" ");
  const jargon = [...new Set((first.match(JARGON) ?? []).map((j) => j.toLowerCase()))];
  const audience = AUDIENCE.exec(first);
  const what = home.descriptions[0]?.text ?? "";
  const evidence = [
    home.h1 && `Main heading: ${home.h1}`,
    home.opening && `Opening text: ${clip(home.opening, 240)}`,
  ].filter((x): x is string => Boolean(x));
  if (first.split(/\s+/).filter(Boolean).length < 12)
    return component(
      "parsability",
      "weak",
      "The homepage has almost no text that says what the brand does. AI tools read the opening first.",
      evidence,
    );
  const plain = audience && jargon.length === 0 && (!what || overlap(first, what) > 0);
  if (plain)
    return component(
      "parsability",
      "strong",
      `The homepage opening says what you do and who it is for ("${audience![0]}…"), without vague language.`,
      evidence,
    );
  const notes = [
    !audience && "It does not say who the brand is for.",
    jargon.length && `It uses vague words AI tools cannot pin down: ${jargon.join(", ")}.`,
  ].filter(Boolean);
  return component(
    "parsability",
    "developing",
    `The opening is mostly clear. ${notes.join(" ")}`,
    evidence,
  );
}

/** Description Consistency: every description compared with the core one. */
export function consistency(home: HomeScan, external: CitationAnswers["descriptions"]) {
  const all = [
    ...home.descriptions.map((d) => ({ source: d.source, text: d.text })),
    ...external.map((d) => ({ source: d.platform || "Another platform", text: d.text })),
  ];
  const core = all[0] ?? (home.opening ? { source: "Homepage opening", text: home.opening } : null);
  if (!core) {
    return component(
      "consistency",
      "weak",
      "The homepage has no meta description or opening text to compare against.",
    );
  }
  const others = all.filter((d) => d !== core);
  if (!others.length) {
    return component(
      "consistency",
      "weak",
      "Only one description of the brand was found, so there is nothing to compare. Add how you describe the brand on other platforms.",
    );
  }
  const scored = others.map((d) => ({ ...d, match: overlap(core.text, d.text) }));
  const mismatched = scored.filter((d) => d.match < 0.3);
  const minor = scored.filter((d) => d.match >= 0.3 && d.match < 0.5);
  const evidence = [...mismatched, ...minor].map(
    (d) => `${d.source}: ${Math.round(d.match * 100)}% match. "${clip(d.text, 160)}"`,
  );
  const found = `${scored.length} description${scored.length === 1 ? "" : "s"} compared with your ${core.source.toLowerCase()}: ${scored.length - mismatched.length - minor.length} consistent, ${minor.length} slightly different, ${mismatched.length} different.`;
  let rating: Rating;
  if (!mismatched.length && !minor.length) rating = "strong";
  else if (mismatched.length === 0 || (mismatched.length === 1 && scored.length >= 3))
    rating = "developing";
  else rating = "weak";
  if (rating === "strong" && !external.length) {
    return component(
      "consistency",
      "developing",
      `${found} Add how you describe the brand on other platforms to confirm it is consistent everywhere.`,
    );
  }
  return component("consistency", rating, found, evidence);
}

function pillarRating(a: CitationAnswers): ComponentResult {
  const n = a.pillars.length;
  if (n === 0) return component("pillars", "weak", "No content pillars listed.");
  const list = `Your pillars: ${a.pillars.join(", ")}.`;
  if (n >= 3 && n <= 4 && a.cadence === "all")
    return component("pillars", "strong", `${list} Each one has new content in the last 3 months.`);
  const notes: string[] = [];
  if (n < 3) notes.push("The framework recommends 3 to 4 pillars.");
  if (n > 4)
    notes.push("More than 4 pillars spreads the work thin; the framework recommends 3 to 4.");
  if (a.cadence !== "all") notes.push("Not every pillar has new content in the last 3 months.");
  return component("pillars", "developing", `${list} ${notes.join(" ")}`);
}

/**
 * Platform Authority: presence is read from the profile links on the site; the
 * user confirms which ones are active, since activity cannot be crawled.
 */
function platformRating(home: HomeScan, a: CitationAnswers): ComponentResult {
  const found = PLATFORMS.filter((p) => home.profiles.some((x) => x.platform === p.id));
  const present = PLATFORMS.filter(
    (p) => found.includes(p) || a.platforms[p.id] === "listed" || a.platforms[p.id] === "active",
  );
  const active = present.filter((p) => a.platforms[p.id] === "active");
  const text = `${
    found.length
      ? `Your site links to ${found.map((p) => p.label).join(", ")}.`
      : "Your site does not link to any profiles on priority platforms."
  } ${active.length ? `You post regularly on ${active.map((p) => p.label).join(", ")}.` : "None marked as active yet."}`;
  const rating: Rating =
    active.length >= 3 ? "strong" : present.length >= 1 ? "developing" : "weak";
  const evidence = found.length
    ? []
    : [
        "Link your profiles from the homepage footer and list them as sameAs in your Organization schema, so AI tools connect them to you.",
      ];
  return component(
    "platforms",
    rating,
    text,
    evidence,
    found.length && active.length ? "both" : found.length ? "measured" : "answers",
  );
}

/** Can the assistants' crawlers read the pages' text without running JavaScript? */
function javascriptGate(pages: PageScan[]): GeoCheckItem {
  const weak = pages.filter((p) => p.readable === "weak");
  const thin = pages.filter((p) => p.readable === "developing");
  const base = { id: "no-javascript", label: "Readable without JavaScript" };
  const list = [...weak, ...thin].map((p) => `${p.title || p.url}: little text in the HTML`);
  const examples = list.length
    ? { label: "Pages to check", items: list.slice(0, 6), more: Math.max(0, list.length - 6) }
    : undefined;
  if (weak.length)
    return {
      ...base,
      rating: "weak",
      found: `${weak.length} of ${pages.length} pages show almost no text to assistants that do not run JavaScript, like ChatGPT, Claude and Perplexity.`,
      fix: "Serve the main content as HTML from the server (server rendering, prerendering or static pages).",
      examples,
    };
  if (thin.length)
    return {
      ...base,
      rating: "developing",
      found: `${thin.length} of ${pages.length} pages have little text in their HTML.`,
      fix: "Check that the main content is in the HTML the server sends, not added by JavaScript.",
      examples,
    };
  return {
    ...base,
    rating: "strong",
    found: `All ${pages.length} pages carry their text in the HTML.`,
    fix: null,
  };
}

function claimsRating(pages: PageScan[]): ComponentResult {
  const rating = averageRating(pages.map((p) => p.claims));
  const strongPages = pages.filter((p) => p.claims === "strong").length;
  const weakPages = pages.filter((p) => p.claims === "weak");
  return component(
    "claims",
    rating,
    `${strongPages} of ${pages.length} page${pages.length === 1 ? "" : "s"} carry several specific claims with a source.`,
    weakPages.map((p) => `Few specific claims: ${p.title || p.url}`),
  );
}

function structureRating(pages: PageScan[]): ComponentResult {
  const articles = pages.filter((p) => p.kind === "article");
  if (!articles.length)
    return component("structure", "weak", "No articles were checked. Add at least one article.");
  const good = articles.filter((p) => averageRating(p.structure) === "strong");
  const some = articles.filter((p) => averageRating(p.structure) !== "weak");
  const rating: Rating =
    good.length === articles.length && articles.length >= 2
      ? "strong"
      : some.length >= 1
        ? "developing"
        : "weak";
  const short = articles.filter((p) => averageRating(p.structure) !== "strong");
  return component(
    "structure",
    rating,
    `${good.length} of ${articles.length} article${articles.length === 1 ? "" : "s"} use the full citation structure.${
      rating !== "strong" && good.length === articles.length && articles.length < 2
        ? " Check at least 2 articles to confirm it is consistent."
        : ""
    }`,
    short.map((p) => `Needs the citation structure: ${p.title || p.url}`),
  );
}

const DIAGNOSES = {
  access:
    "AI assistants cannot read your site properly yet. Fix the access problems above first: until their crawlers can reach the pages and read the text, none of the nine components can earn citations.",
  foundation:
    "Foundation problem. All three Level 1 components are Weak, so AI tools cannot tell clearly who you are. More content or community work will not earn reliable citations until Level 1 is fixed.",
  nothingToCite:
    "AI tools can describe you correctly, but have nothing specific to cite and no outside sources backing you up. Build Level 2 content next and start Level 3 alongside it.",
  isolation:
    "You are building credibility in isolation. AI tools know you and have content to cite, but few outside sources back you up, which holds citations back. Level 3 is the priority.",
  allStrong:
    "All three levels are working together, so each one raises the return on the others. Run this again at regular intervals to catch any component that starts to slip.",
  general:
    "Fix the gaps in order: Level 1 first, because everything attaches to it, then Level 2, with Level 3 built alongside it. The aim is not Strong everywhere at once, but the most important gaps first.",
};

/** Works out all nine components, the score, the diagnosis and the next priorities. */
export function scoreCitation(
  pages: PageScan[],
  home: HomeScan,
  answers: CitationAnswers,
  access: AccessInput | null = null,
): CitationResult {
  const homeUrl = pages.find((p) => p.kind === "home")?.url ?? pages[0]?.url ?? "";
  const gates = {
    crawlers: access && homeUrl ? crawlerAccess(access, homeUrl) : null,
    javascript: javascriptGate(pages),
  };
  const consistent = consistency(home, answers.descriptions);
  const comps: ComponentResult[] = [
    parsability(home),
    { ...consistent, source: answers.descriptions.length ? "both" : "measured" },
    claimsRating(pages),
    { ...pillarRating(answers), source: "answers" },
    fromAnswer("proof", answers.proof),
    structureRating(pages),
    platformRating(home, answers),
    fromAnswer("corroboration", answers.corroboration),
    fromAnswer("community", answers.community),
  ];
  const levels = LEVELS.map((l) => {
    const components = comps.filter((c) => c.level === l.id);
    return { ...l, rating: averageRating(components.map((c) => c.rating)), components };
  });
  const score = Math.round(
    (comps.reduce((sum, c) => sum + POINTS[c.rating], 0) / (comps.length * 2)) * 100,
  );
  const [l1, l2, l3] = levels as [(typeof levels)[0], (typeof levels)[0], (typeof levels)[0]];
  let diagnosis = DIAGNOSES.general;
  if (gates.crawlers?.rating === "weak" || gates.javascript.rating === "weak")
    diagnosis = DIAGNOSES.access;
  else if (l1.components.every((c) => c.rating === "weak")) diagnosis = DIAGNOSES.foundation;
  else if (comps.every((c) => c.rating === "strong")) diagnosis = DIAGNOSES.allStrong;
  else if (l1.rating === "strong" && l2.rating === "strong" && l3.rating === "weak")
    diagnosis = DIAGNOSES.isolation;
  else if (l1.rating === "strong" && l2.rating === "weak" && l3.rating === "weak")
    diagnosis = DIAGNOSES.nothingToCite;
  // Sequencing principle: Level 1 first, then Level 2 with Level 3 alongside it.
  const order: LevelId[] = ["level1", "level2", "level3"];
  const priorities = comps
    .filter((c) => c.rating !== "strong")
    .sort(
      (a, b) =>
        order.indexOf(a.level) - order.indexOf(b.level) || POINTS[a.rating] - POINTS[b.rating],
    )
    .slice(0, 3)
    .map((c) => c.id);
  return {
    score,
    rating: ratingFor(score),
    levels,
    diagnosis,
    priorities,
    pages: pages.map((p) => ({ url: p.url, kind: p.kind, title: p.title, score: p.score })),
    gates,
    measured: comps.filter((c) => c.source !== "answers").length,
  };
}
