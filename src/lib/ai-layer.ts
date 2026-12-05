// Shapes and checks for the AI layer's built-in reads and on-demand write-ups
// (Ndumiso, 5 December 2026). The AI explains and groups; code counts, quotes
// and decides. Every list the AI returns is rebuilt here from the real data by
// id, so a count or a quote can never be made up. Pure, safe on client and server.

/** Removes dashes used as punctuation (Ndumiso's writing rule). */
export function noDash(text: string): string {
  return text
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/\s+-\s+/g, ", ")
    .replace(/,\s*,/g, ",")
    .trim();
}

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

export type PageDigest = {
  url: string;
  title: string;
  h1: string;
  headings: string[];
  /** The first words of the main text. */
  opening: string;
};

/** What the AI reads of a page: title, H1, H2 and H3 headings, and the opening text. */
export function pageDigest(html: string, url: string, openingChars = 700): PageDigest {
  const clean = html
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(nav|footer|header|aside|form)\b[\s\S]*?<\/\1>/gi, " ");
  const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").slice(0, 200);
  const h1 = decode(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(clean)?.[1] ?? "").slice(0, 200);
  const headings = [...clean.matchAll(/<h([23])\b[^>]*>([\s\S]*?)<\/h\1>/gi)]
    .map((m) => decode(m[2] ?? ""))
    .filter((h) => h.length >= 3 && h.length <= 140)
    .slice(0, 20);
  const body = /<(main|article)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(clean)?.[2] ?? clean;
  const paragraphs = [...body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => decode(m[1] ?? ""))
    .filter((p) => p.split(" ").length >= 6);
  const text = (paragraphs.length ? paragraphs.join(" ") : decode(body)).slice(0, openingChars);
  return { url, title, h1, headings, opening: text };
}

export function digestText(d: PageDigest): string {
  return [
    `URL: ${d.url}`,
    `Title: ${d.title || "(none)"}`,
    `H1: ${d.h1 || "(none)"}`,
    d.headings.length
      ? `Headings:\n${d.headings.map((h) => `- ${h}`).join("\n")}`
      : "Headings: (none)",
    `Opening text: ${d.opening || "(none)"}`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Cannibalisation: the AI read of two pages on Watch.

export type WatchRead = {
  /** What each page is really for, in a sentence. */
  pages: Array<{ url: string; intent: string }>;
  /** Whether the AI thinks the two pages answer the same question. */
  same: "same" | "different" | "unclear";
  /** Why, in one or two sentences. */
  why: string;
  /** What to do so Google can tell them apart (or which to keep, if the same). */
  action: string;
};

export function cleanWatchRead(raw: unknown, urls: [string, string]): WatchRead | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const pages = Array.isArray(r["pages"]) ? (r["pages"] as Array<Record<string, unknown>>) : [];
  const intents = urls.map((u, i) => {
    const p = pages.find((x) => x?.["url"] === u) ?? pages[i];
    return typeof p?.["intent"] === "string" ? noDash(String(p["intent"])).slice(0, 240) : "";
  });
  const same = r["same"];
  const why = typeof r["why"] === "string" ? noDash(r["why"]).slice(0, 400) : "";
  const action = typeof r["action"] === "string" ? noDash(r["action"]).slice(0, 400) : "";
  if (!intents[0] || !intents[1] || !why || !action) return null;
  return {
    pages: urls.map((url, i) => ({ url, intent: intents[i]! })),
    same: same === "same" || same === "different" ? same : "unclear",
    why,
    action,
  };
}

// ---------------------------------------------------------------------------
// Grouping by id: listening themes and competitors' pain points.

export type Grouped<T> = {
  title: string;
  /** What to make of it: a content angle, or what a competitor's customers lack. */
  angle: string;
  items: T[];
};

/**
 * Rebuilds the AI's groups from the real items. Unknown ids are dropped, an
 * item counts in its first group only, and groups left with fewer than
 * `minItems` are removed. Biggest groups first.
 */
export function groupsFromIds<T extends { id: number }>(
  raw: unknown,
  items: T[],
  opts: { minItems?: number; max?: number } = {},
): Array<Grouped<T>> {
  const byId = new Map(items.map((i) => [i.id, i]));
  const used = new Set<number>();
  const list = Array.isArray((raw as { groups?: unknown })?.groups)
    ? ((raw as { groups: unknown[] }).groups as Array<Record<string, unknown>>)
    : [];
  const out: Array<Grouped<T>> = [];
  for (const g of list) {
    const title = typeof g?.["title"] === "string" ? noDash(g["title"]).slice(0, 90) : "";
    const angle = typeof g?.["angle"] === "string" ? noDash(g["angle"]).slice(0, 300) : "";
    const ids = Array.isArray(g?.["ids"]) ? (g["ids"] as unknown[]).map(Number) : [];
    const members = ids
      .filter((id) => byId.has(id) && !used.has(id))
      .map((id) => {
        used.add(id);
        return byId.get(id)!;
      });
    if (title && members.length >= (opts.minItems ?? 2)) out.push({ title, angle, items: members });
  }
  return out.sort((a, b) => b.items.length - a.items.length).slice(0, opts.max ?? 6);
}

// ---------------------------------------------------------------------------
// Report summary.

export type ReportSummary = { headline: string; points: string[] };

// ---------------------------------------------------------------------------
// On-demand write-ups (credits).

export type BriefWriteup = {
  h1: string;
  intro: string;
  outline: Array<{ heading: string; level: 2 | 3; covers: string }>;
  faqs: string[];
  angle: string;
};

export function cleanBriefWriteup(raw: unknown): BriefWriteup | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const s = (v: unknown, max: number) => (typeof v === "string" ? noDash(v).slice(0, max) : "");
  const outline = (
    Array.isArray(r["outline"]) ? (r["outline"] as Array<Record<string, unknown>>) : []
  )
    .map((o) => ({
      heading: s(o?.["heading"], 140),
      level: (Number(o?.["level"]) === 3 ? 3 : 2) as 2 | 3,
      covers: s(o?.["covers"], 400),
    }))
    .filter((o) => o.heading)
    .slice(0, 16);
  const faqs = (Array.isArray(r["faqs"]) ? r["faqs"] : [])
    .map((f) => s(f, 200))
    .filter(Boolean)
    .slice(0, 8);
  const out = {
    h1: s(r["h1"], 140),
    intro: s(r["intro"], 900),
    outline,
    faqs,
    angle: s(r["angle"], 400),
  };
  return out.h1 && out.outline.length >= 3 ? out : null;
}

export type WhyCited = {
  reasons: string[];
  changes: string[];
};

export function cleanWhyCited(raw: unknown): WhyCited | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const list = (v: unknown, n: number) =>
    (Array.isArray(v) ? v : [])
      .filter((x): x is string => typeof x === "string")
      .map((x) => noDash(x).slice(0, 400))
      .filter(Boolean)
      .slice(0, n);
  const out = { reasons: list(r["reasons"], 5), changes: list(r["changes"], 6) };
  return out.reasons.length && out.changes.length ? out : null;
}

/** Brief write-ups use the brief's own figures; everything else stays words. */
export function briefMarkdownFromWriteup(keyword: string, w: BriefWriteup): string {
  return [
    `# ${w.h1}`,
    "",
    `Keyword: ${keyword}`,
    "",
    `Angle: ${w.angle}`,
    "",
    "## Opening",
    "",
    w.intro,
    "",
    "## Outline",
    "",
    ...w.outline.map((o) => `${o.level === 2 ? "##" : "###"} ${o.heading}\n\n${o.covers}\n`),
    w.faqs.length ? "## Questions to answer\n" : "",
    ...w.faqs.map((f) => `- ${f}`),
  ].join("\n");
}
