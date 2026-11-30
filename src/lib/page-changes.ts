// Automatic change detection on the pages that matter: what changed on a page
// (title, meta description, H1, status, canonical, noindex, content length,
// internal links out) and how many internal links point to it, so every
// change can be lined up with its clicks before and after. Search Console
// cannot see any of this. Pure functions, shared by the server and tests.
import { parsePage, sameSite } from "./site-audit";

export type Snapshot = {
  status: number;
  redirectTo: string | null;
  title: string;
  meta: string;
  h1: string;
  canonical: string | null;
  noindex: boolean;
  words: number;
  linksOut: number;
};

export type ChangeField =
  | "status"
  | "redirect"
  | "title"
  | "meta"
  | "h1"
  | "canonical"
  | "noindex"
  | "words"
  | "links_out"
  | "links_in";

export type Change = { field: ChangeField; old: string; new: string };

export const FIELD_LABEL: Record<ChangeField, string> = {
  status: "Status code",
  redirect: "Redirect",
  title: "Title",
  meta: "Meta description",
  h1: "H1",
  canonical: "Canonical",
  noindex: "Noindex",
  words: "Content length",
  links_out: "Internal links out",
  links_in: "Internal links pointing here",
};

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

function decode(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)));
}

/** What the watcher records about one page. */
export function snapshotPage(
  html: string,
  url: string,
  status: number,
  redirectTo: string | null = null,
): Snapshot {
  if (status < 200 || status >= 300 || !html)
    return {
      status,
      redirectTo,
      title: "",
      meta: "",
      h1: "",
      canonical: null,
      noindex: false,
      words: 0,
      linksOut: 0,
    };
  const parsed = parsePage(html, url);
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? "";
  const body = html
    .replace(/<(script|style|noscript|template|svg|nav|header|footer)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  return {
    status,
    redirectTo,
    title: clean(parsed.title),
    meta: clean(parsed.meta),
    h1: clean(decode(h1.replace(/<[^>]+>/g, " "))),
    canonical: parsed.canonical,
    noindex: parsed.noindex,
    words: clean(decode(body)).split(" ").filter(Boolean).length,
    linksOut: parsed.links.filter((l) => sameSite(l, host) && l !== url).length,
  };
}

/** The changes between two snapshots that are worth a line in the log. */
export function diffSnapshots(before: Snapshot, after: Snapshot): Change[] {
  const out: Change[] = [];
  const text = (field: ChangeField, a: string, b: string) => {
    if (a !== b) out.push({ field, old: a, new: b });
  };
  text("status", String(before.status), String(after.status));
  text("redirect", before.redirectTo ?? "", after.redirectTo ?? "");
  // Content fields only compare when both versions loaded.
  const ok = (s: Snapshot) => s.status >= 200 && s.status < 300;
  if (ok(before) && ok(after)) {
    text("title", before.title, after.title);
    text("meta", before.meta, after.meta);
    text("h1", before.h1, after.h1);
    text("canonical", before.canonical ?? "", after.canonical ?? "");
    if (before.noindex !== after.noindex)
      out.push({
        field: "noindex",
        old: before.noindex ? "yes" : "no",
        new: after.noindex ? "yes" : "no",
      });
    // Content length: at least 100 words and 20% either way, so ads and dates do not count.
    const dw = after.words - before.words;
    if (Math.abs(dw) >= 100 && Math.abs(dw) >= 0.2 * Math.max(before.words, 1))
      out.push({ field: "words", old: String(before.words), new: String(after.words) });
    const dl = after.linksOut - before.linksOut;
    if (Math.abs(dl) >= 3 || (before.linksOut > 0 && after.linksOut === 0))
      out.push({ field: "links_out", old: String(before.linksOut), new: String(after.linksOut) });
  }
  return out;
}

/** Internal links pointing at each page, from a crawl inventory (pages with their link targets). */
export function inboundCounts(pages: Array<{ u: string; l: number[] }>): Map<string, number> {
  const counts = new Map<string, number>(pages.map((p) => [p.u, 0]));
  for (const p of pages)
    for (const i of p.l) {
      const target = pages[i]?.u;
      if (target) counts.set(target, (counts.get(target) ?? 0) + 1);
    }
  return counts;
}

/**
 * Pages whose internal links in changed a lot between two crawls: by 3 or
 * more and by 30% or more, or down to none (an orphan). Biggest change first.
 */
export function inboundChanges(
  before: Array<{ u: string; l: number[] }>,
  after: Array<{ u: string; l: number[] }>,
  limit = 25,
): Array<{ url: string; old: number; new: number }> {
  const a = inboundCounts(before);
  const b = inboundCounts(after);
  const out: Array<{ url: string; old: number; new: number }> = [];
  for (const [url, now] of b) {
    const was = a.get(url);
    if (was === undefined) continue; // a new page, not a change
    const d = now - was;
    if ((Math.abs(d) >= 3 && Math.abs(d) >= 0.3 * Math.max(was, 1)) || (was > 0 && now === 0))
      out.push({ url, old: was, new: now });
  }
  return out.sort((x, y) => Math.abs(y.new - y.old) - Math.abs(x.new - x.old)).slice(0, limit);
}
