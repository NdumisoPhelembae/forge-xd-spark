// Suggested clusters from the latest crawl (Topical Authority Playbook). Rule
// based: find pages that sell (destinations), then group articles around them
// by shared topic words and existing links. Suggestions are approved by the
// user before they become clusters. Pure functions.
import { CORE_TYPES, guessType, type PostType } from "./clusters";

export type InventoryPage = { u: string; t: string; l: number[] };

export type SuggestedPost = {
  url: string;
  title: string;
  type: PostType;
  linksToDestination: boolean;
  score: number;
  inCluster: string | null;
  /** False when the crawl could not read a title; the name comes from the address. */
  titleFound: boolean;
};

export type SuggestedCluster = {
  name: string;
  destination: string;
  destinationTitle: string;
  posts: SuggestedPost[];
  missing: PostType[];
  existing: string | null; // name of a cluster that already uses this destination
};

export type TopicGroup = { topic: string; posts: Array<{ url: string; title: string }> };

export type Suggestions = {
  clusters: SuggestedCluster[];
  offersWithoutPosts: Array<{ url: string; title: string }>;
  topicsWithoutDestination: TopicGroup[];
  articleCount: number;
};

const COMMERCIAL_PATH =
  /\/(services?|courses?|products?|shop|store|pricing|plans?|packages?|membership|mentorship|coaching|consult(ing|ation)?|programs?|programmes?|academy|hire|book(ing)?|work-with-(me|us)|offers?|solutions?|bootcamp|masterclass|signals?)(\/|-|$)/i;
const COMMERCIAL_TITLE =
  /\b(services?|course|courses|pricing|plans?|packages?|membership|mentorship|coaching|consultation|consulting|programme|program|academy|bootcamp|masterclass|book a call|enrol|enroll|agency|hire us|work with (me|us)|shop)\b/i;
const NOT_CONTENT =
  /\/(category|tag|author|page|feed|cart|checkout|my-account|account|login|register|wp-login|search|privacy|privacy-policy|terms|terms-and-conditions|cookie|cookies|disclaimer|refund|contact|contact-us|about|about-us|sitemap|certificates?|lessons?|topics?|quiz(zes)?|groups?|members?|forums?|product-category|product-tag|wishlist)(\/|$)/i;

const STOP = new Set(
  (
    "a an and are as at be by for from how i in is it its of on or our the this to was what when where which who why will with you your vs " +
    "do does did can should could would than then into about after before more most best top guide guides complete ultimate beginners beginner " +
    "tips step steps way ways learn learning get got make need use using new year years 2023 2024 2025 2026 2027 really actually simple easy " +
    "course courses services service page home official online free review reviews example examples template templates"
  ).split(" "),
);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w))
    .map((w) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
}

function slugText(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname).replace(/[/_.-]+/g, " ");
  } catch {
    return "";
  }
}

/** The title without the site name part ("Prop firms | GhostTraders" becomes "Prop firms"). */
export function cleanTitle(title: string): string {
  const parts = title.split(/\s+[|·•–—-]\s+/);
  return (parts[0] ?? title).trim() || title.trim();
}

/** A readable name from the address, for pages with no title. */
function fromAddress(url: string): string {
  const words = slugText(url).trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : url;
}

function isHome(url: string): boolean {
  try {
    return new URL(url).pathname.replace(/\/+$/, "") === "";
  } catch {
    return false;
  }
}

export function pageKey(u: string): string {
  try {
    const x = new URL(u);
    return `${x.hostname.replace(/^www\./, "")}${x.pathname.replace(/\/+$/, "")}`;
  } catch {
    return u;
  }
}

export function isDestination(p: InventoryPage, notOffers: Set<string> = new Set()): boolean {
  if (isHome(p.u) || NOT_CONTENT.test(new URL(p.u).pathname)) return false;
  if (notOffers.has(pageKey(p.u))) return false;
  const title = cleanTitle(p.t);
  if (title.endsWith("?")) return false;
  // An offer in its own folder (/courses/x/, /services/x/, /product/x/) or a top level offer page.
  if (COMMERCIAL_PATH.test(new URL(p.u).pathname)) return true;
  if (!COMMERCIAL_TITLE.test(title)) return false;
  // Posts about offers ("Free trading course with certificate", "How much does it cost
  // to hire...") are articles: an offer's title names the offer, not a deal or a question.
  return (
    guessType(title) === "Question" &&
    !/^(how|what|why|when|which|should|is|are|can|do|does)\b/i.test(title)
  );
}

export function suggestClusters(
  pages: InventoryPage[],
  existing: Array<{ name: string; destination: string; posts: string[] }> = [],
  siteHost = "",
  notOffers: string[] = [],
): Suggestions {
  const key = pageKey;
  const ignored = new Set(notOffers.map(pageKey));
  const brand = new Set(words(siteHost.split(".")[0] ?? ""));
  const termsOf = (p: InventoryPage) =>
    new Set([...words(cleanTitle(p.t)), ...words(slugText(p.u))].filter((w) => !brand.has(w)));

  const destIdx = pages.map((p, i) => (isDestination(p, ignored) ? i : -1)).filter((i) => i >= 0);
  const destSet = new Set(destIdx);
  const articleIdx = pages
    .map((p, i) => i)
    .filter(
      (i) =>
        !destSet.has(i) && !isHome(pages[i]!.u) && !NOT_CONTENT.test(new URL(pages[i]!.u).pathname),
    );

  // Inverse document frequency over articles and destinations.
  const docs = [...articleIdx, ...destIdx].map((i) => termsOf(pages[i]!));
  const df = new Map<string, number>();
  for (const d of docs) for (const t of d) df.set(t, (df.get(t) ?? 0) + 1);
  const n = Math.max(1, docs.length);
  const idf = (t: string) => {
    const f = df.get(t) ?? 0;
    // On a real site, words on more than a third of the pages say nothing about the topic.
    return f === 0 || (f / n > 0.34 && f >= 10) ? 0 : Math.log(1 + n / f);
  };
  const destTerms = new Map(
    destIdx.map((i) => [i, new Set([...termsOf(pages[i]!)].filter((t) => idf(t) > 0))]),
  );

  const inCluster = new Map<string, string>();
  for (const c of existing) for (const u of c.posts) inCluster.set(key(u), c.name);
  const existingByDest = new Map(existing.map((c) => [key(c.destination), c.name]));

  const assigned = new Map<number, Array<{ i: number; score: number; links: boolean }>>();
  const unassigned: number[] = [];
  for (const a of articleIdx) {
    const at = termsOf(pages[a]!);
    let best = -1;
    let bestScore = 0;
    let bestLinks = false;
    for (const d of destIdx) {
      const dt = destTerms.get(d)!;
      let s = 0;
      let shared = 0;
      for (const t of at)
        if (dt.has(t)) {
          s += idf(t);
          shared += 1;
        }
      const links = pages[a]!.l.includes(d);
      // Shared topic words are the signal; an existing link adds weight but is not enough alone.
      if (shared === 0) continue;
      s += links ? 1 : 0;
      if (s > bestScore) {
        bestScore = s;
        best = d;
        bestLinks = links;
      }
    }
    if (best >= 0 && bestScore >= 1.2) {
      assigned.set(best, [
        ...(assigned.get(best) ?? []),
        { i: a, score: bestScore, links: bestLinks },
      ]);
    } else unassigned.push(a);
  }

  const clusters: SuggestedCluster[] = [];
  const offersWithoutPosts: Suggestions["offersWithoutPosts"] = [];
  for (const d of destIdx) {
    const list = (assigned.get(d) ?? []).sort((x, y) => y.score - x.score).slice(0, 12);
    const dest = pages[d]!;
    if (!list.length) {
      offersWithoutPosts.push({ url: dest.u, title: cleanTitle(dest.t) || fromAddress(dest.u) });
      continue;
    }
    const posts = list.map((x) => {
      const p = pages[x.i]!;
      const title = cleanTitle(p.t) || fromAddress(p.u);
      return {
        url: p.u,
        title,
        type: guessType(title),
        linksToDestination: x.links,
        score: Math.round(x.score * 10) / 10,
        inCluster: inCluster.get(key(p.u)) ?? null,
        titleFound: Boolean(p.t.trim()),
      };
    });
    const have = new Set(posts.map((p) => p.type));
    clusters.push({
      name: cleanTitle(dest.t) || fromAddress(dest.u),
      destination: dest.u,
      destinationTitle: dest.t,
      posts,
      missing: CORE_TYPES.filter((t) => !have.has(t)),
      existing: existingByDest.get(key(dest.u)) ?? null,
    });
  }
  clusters.sort((a, b) => b.posts.length - a.posts.length);
  // Articles beyond the 12 kept for a cluster go back to the topic groups.
  for (const d of destIdx)
    for (const x of (assigned.get(d) ?? []).sort((p, q) => q.score - p.score).slice(12))
      unassigned.push(x.i);

  // Articles with no destination: group by their strongest shared topic word.
  const groups = new Map<string, number[]>();
  for (const a of unassigned) {
    const t = [...termsOf(pages[a]!)]
      .filter((w) => idf(w) > 0)
      .sort((x, y) => (df.get(y) ?? 0) - (df.get(x) ?? 0));
    const topic = t.find((w) => (df.get(w) ?? 0) >= 3);
    if (topic) groups.set(topic, [...(groups.get(topic) ?? []), a]);
  }
  const topicsWithoutDestination = [...groups.entries()]
    .filter(([, list]) => list.length >= 3)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 8)
    .map(([topic, list]) => ({
      topic,
      posts: list.slice(0, 12).map((i) => ({
        url: pages[i]!.u,
        title: cleanTitle(pages[i]!.t) || fromAddress(pages[i]!.u),
      })),
    }));

  return {
    clusters,
    offersWithoutPosts,
    topicsWithoutDestination,
    articleCount: articleIdx.length,
  };
}
