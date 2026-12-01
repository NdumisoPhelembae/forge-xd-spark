// AI visibility for one site, in one story: Seen (impressions in Google's AI
// Overviews and AI Mode, from the Search Console Generative AI export),
// Mentioned (how often AI answers name the site, from DataForSEO), Visited
// (visits from AI assistants, from Google Analytics) and Fix (the site scan:
// the GEO page check on the homepage and top pages, with the access checks).
// The page table joins all four by page. Pure functions shared by the server
// and the browser.
import { parseCsv } from "./visibility-gap";
import type { GeoCheckItem, GeoResult, Rating } from "./geo-check";
import { crawlerAccess, type AccessInput } from "./ai-access";
import { cleanPage } from "./ai-referrals";

// ---------- Seen: the Search Console Generative AI export ----------

export type AiImpressions = {
  /** First and last day in the export (YYYY-MM-DD). */
  start: string | null;
  end: string | null;
  total: number;
  pages: Array<{ url: string; impressions: number }>;
  days: Array<{ date: string; impressions: number }>;
};

export class ExportReadError extends Error {}

const num = (v: string | undefined) => {
  const n = Number(String(v ?? "").replace(/[,\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

function column(header: string[], test: RegExp): number {
  return header.findIndex((h) => test.test(h.trim().toLowerCase()));
}

/**
 * Reads the CSV files from the Generative AI report's export (a zip with
 * Pages.csv and a dates file, or one of those CSVs on its own).
 */
export function readGenAiExport(files: Array<{ name: string; text: string }>): AiImpressions {
  const out: AiImpressions = { start: null, end: null, total: 0, pages: [], days: [] };
  for (const f of files) {
    const rows = parseCsv(f.text).filter((r) => r.some((c) => c.trim()));
    if (rows.length < 2) continue;
    const header = rows[0]!;
    const imp = column(header, /impression/);
    if (imp < 0) continue;
    const page = column(header, /page|url/);
    const date = column(header, /^date|day/);
    if (page >= 0 && !out.pages.length)
      out.pages = rows
        .slice(1)
        .map((r) => ({ url: (r[page] ?? "").trim(), impressions: num(r[imp]) }))
        .filter((p) => /^https?:\/\//.test(p.url))
        .slice(0, 1000);
    else if (date >= 0 && !out.days.length)
      out.days = rows
        .slice(1)
        .map((r) => ({ date: (r[date] ?? "").trim().slice(0, 10), impressions: num(r[imp]) }))
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date))
        .sort((a, b) => a.date.localeCompare(b.date));
  }
  if (!out.pages.length && !out.days.length)
    throw new ExportReadError(
      "This does not look like the Generative AI report's export. In Search Console, open Generative AI under Performance, click Export, choose Download CSV, and upload the zip.",
    );
  out.start = out.days[0]?.date ?? null;
  out.end = out.days[out.days.length - 1]?.date ?? null;
  // The chart counts the site once per answer; pages count each linked page.
  out.total = out.days.length
    ? out.days.reduce((s, d) => s + d.impressions, 0)
    : out.pages.reduce((s, p) => s + p.impressions, 0);
  return out;
}

export function cleanImpressions(input: unknown): AiImpressions | null {
  const i = (input ?? {}) as Record<string, unknown>;
  const pages = Array.isArray(i["pages"])
    ? (i["pages"] as Array<Record<string, unknown>>)
        .map((p) => ({
          url: String(p?.["url"] ?? "").slice(0, 2048),
          impressions: Math.max(0, Math.round(Number(p?.["impressions"]) || 0)),
        }))
        .filter((p) => /^https?:\/\//.test(p.url))
        .slice(0, 1000)
    : [];
  const days = Array.isArray(i["days"])
    ? (i["days"] as Array<Record<string, unknown>>)
        .map((d) => ({
          date: String(d?.["date"] ?? "").slice(0, 10),
          impressions: Math.max(0, Math.round(Number(d?.["impressions"]) || 0)),
        }))
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date))
        .slice(0, 600)
    : [];
  if (!pages.length && !days.length) return null;
  days.sort((a, b) => a.date.localeCompare(b.date));
  return {
    start: days[0]?.date ?? null,
    end: days[days.length - 1]?.date ?? null,
    total: days.length
      ? days.reduce((s, d) => s + d.impressions, 0)
      : pages.reduce((s, p) => s + p.impressions, 0),
    pages,
    days,
  };
}

/** The last 28 days of the export against the 28 before, when the export is long enough. */
export function impressionsTrend(data: AiImpressions): { now: number; before: number | null } {
  const days = data.days;
  if (days.length < 28) return { now: data.total, before: null };
  const last = days.slice(-28).reduce((s, d) => s + d.impressions, 0);
  const prior =
    days.length >= 56 ? days.slice(-56, -28).reduce((s, d) => s + d.impressions, 0) : null;
  return { now: last, before: prior };
}

// ---------- Fix: the site scan ----------

export type ScanPage = {
  url: string;
  kind: "home" | "article";
  title: string;
  score: number;
  rating: Rating;
  /** The checks that most need work, worst first. */
  weakest: Array<{ label: string; rating: Rating; fix: string | null }>;
  readable: Rating;
};

export type SiteScan = {
  score: number;
  pages: ScanPage[];
  gates: { crawlers: GeoCheckItem | null; javascript: GeoCheckItem };
};

const ORDER: Record<Rating, number> = { weak: 0, developing: 1, strong: 2 };

export function scanPage(result: GeoResult, kind: "home" | "article"): ScanPage {
  const checks = result.groups.flatMap((g) => g.checks).filter((c) => c.id !== "ai-crawlers");
  return {
    url: result.url,
    kind,
    title: result.title,
    score: result.score,
    rating: result.rating,
    weakest: checks
      .filter((c) => c.rating !== "strong")
      .sort((a, b) => ORDER[a.rating] - ORDER[b.rating])
      .slice(0, 3)
      .map((c) => ({ label: c.label, rating: c.rating, fix: c.fix })),
    readable: checks.find((c) => c.id === "no-javascript")?.rating ?? "strong",
  };
}

/** Scores the scanned pages and adds the site wide access checks. */
export function buildScan(pages: ScanPage[], access: AccessInput | null): SiteScan {
  const home = pages.find((p) => p.kind === "home") ?? pages[0];
  const weak = pages.filter((p) => p.readable === "weak");
  const thin = pages.filter((p) => p.readable === "developing");
  const list = [...weak, ...thin].map((p) => `${p.title || p.url}: little text in the HTML`);
  const javascript: GeoCheckItem = {
    id: "no-javascript",
    label: "Readable without JavaScript",
    ...(weak.length
      ? {
          rating: "weak" as const,
          found: `${weak.length} of ${pages.length} pages show almost no text to assistants that do not run JavaScript, like ChatGPT, Claude and Perplexity.`,
          fix: "Serve the main content as HTML from the server (server rendering, prerendering or static pages).",
        }
      : thin.length
        ? {
            rating: "developing" as const,
            found: `${thin.length} of ${pages.length} pages have little text in their HTML.`,
            fix: "Check that the main content is in the HTML the server sends, not added by JavaScript.",
          }
        : {
            rating: "strong" as const,
            found: `All ${pages.length} pages carry their text in the HTML.`,
            fix: null,
          }),
    ...(list.length
      ? {
          examples: {
            label: "Pages to check",
            items: list.slice(0, 6),
            more: Math.max(0, list.length - 6),
          },
        }
      : {}),
  };
  return {
    score: pages.length ? Math.round(pages.reduce((s, p) => s + p.score, 0) / pages.length) : 0,
    pages,
    gates: { crawlers: access && home ? crawlerAccess(access, home.url) : null, javascript },
  };
}

const isRating = (v: unknown): v is Rating => v === "weak" || v === "developing" || v === "strong";

export function cleanScanPages(input: unknown): ScanPage[] {
  if (!Array.isArray(input)) return [];
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  return (input as Array<Record<string, unknown>>)
    .slice(0, 8)
    .filter((p) => p && typeof p["score"] === "number" && isRating(p["rating"]))
    .map((p) => ({
      url: str(p["url"], 2048),
      kind: p["kind"] === "home" ? ("home" as const) : ("article" as const),
      title: str(p["title"], 300),
      score: Math.max(0, Math.min(100, Math.round(p["score"] as number))),
      rating: p["rating"] as Rating,
      readable: isRating(p["readable"]) ? p["readable"] : "strong",
      weakest: Array.isArray(p["weakest"])
        ? (p["weakest"] as Array<Record<string, unknown>>)
            .filter((w) => w && isRating(w["rating"]))
            .slice(0, 3)
            .map((w) => ({
              label: str(w["label"], 120),
              rating: w["rating"] as Rating,
              fix: w["fix"] ? str(w["fix"], 400) : null,
            }))
        : [],
    }));
}

// ---------- the joined page table ----------

export type PageRow = {
  path: string;
  url: string | null;
  /** Impressions in Google's AI Overviews and AI Mode (Search Console export). */
  aiImpressions: number | null;
  /** Visits from AI assistants (Google Analytics, last 28 days). */
  aiVisits: number | null;
  /** GEO page check score from the latest site scan. */
  score: number | null;
  weakest: string | null;
};

/** One key per page: the path without query or trailing slash. */
const norm = (path: string) => {
  const p = cleanPage(path).split(/[?#]/)[0] ?? "/";
  return p.length > 1 ? p.replace(/\/+$/, "") : "/";
};

const pathOf = (url: string) => {
  try {
    return norm(new URL(url).pathname);
  } catch {
    return norm(url);
  }
};

/** One row per page across the three sources, the most visible pages first. */
export function joinPages(
  impressions: AiImpressions | null,
  visits: Array<{ page: string; sessions: number }> | null,
  scan: SiteScan | null,
  siteUrl: string | null,
  limit = 25,
): PageRow[] {
  const rows = new Map<string, PageRow>();
  const row = (path: string, url: string | null) => {
    let r = rows.get(path);
    if (!r) {
      r = { path, url, aiImpressions: null, aiVisits: null, score: null, weakest: null };
      rows.set(path, r);
    }
    if (!r.url && url) r.url = url;
    return r;
  };
  for (const p of impressions?.pages ?? []) {
    const r = row(pathOf(p.url), p.url);
    r.aiImpressions = (r.aiImpressions ?? 0) + p.impressions;
  }
  const base = siteUrl
    ? `https://${siteUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`
    : null;
  for (const v of visits ?? []) {
    if (v.page === "(not set)") continue;
    const r = row(norm(v.page), base && v.page.startsWith("/") ? `${base}${v.page}` : null);
    r.aiVisits = (r.aiVisits ?? 0) + v.sessions;
  }
  for (const p of scan?.pages ?? []) {
    const r = row(pathOf(p.url), p.url);
    r.score = p.score;
    r.weakest = p.weakest[0]?.label ?? null;
  }
  return [...rows.values()]
    .sort(
      (a, b) =>
        (b.aiImpressions ?? 0) - (a.aiImpressions ?? 0) ||
        (b.aiVisits ?? 0) - (a.aiVisits ?? 0) ||
        (b.score === null ? 0 : 1) - (a.score === null ? 0 : 1),
    )
    .slice(0, limit);
}
