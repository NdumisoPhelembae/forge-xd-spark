// Visibility Gap engine (SOP-001). Pure functions, safe on the client and the
// server. Rules: docs/seo-tool-build-guide.md, section 2.1.

export type QueryRow = {
  query: string;
  clicks: number;
  impressions: number;
  /** Click through rate as a fraction: 0.034 means 3.4%. */
  ctr: number;
  position: number;
};

export type ScoredRow = QueryRow & {
  /** The blended benchmark: the site's own click through rate at this position, mixed with the SOP table. */
  expectedCtr: number;
  missedClicks: number;
  status: "underperforming" | "on-track";
  placeholder: boolean;
  /** The SOP-001 table value for this position. */
  sopCtr: number;
  /** The site's typical click through rate for searches like this at this position, when known. */
  siteCtr: number | null;
  /** How much of the benchmark comes from the site's own curve (0 to 0.7). */
  siteWeight: number;
  /** A question style search ("what is", "how to"...), the kind AI answers take over. */
  question: boolean;
  /**
   * "seen": Google showed an AI answer for it at the last check; "likely": a
   * question style search at the top with no check yet. A title rewrite may
   * not recover these clicks.
   */
  aiAnswer: "seen" | "likely" | null;
};

export type GapGroup = {
  scored: ScoredRow[];
  /** Underperforming keywords with enough impressions to act on, biggest gap first. */
  underperforming: ScoredRow[];
  /** Missed clicks across every underperforming keyword, small ones included. */
  missedClicks: number;
  /** Underperforming keywords left out of the list for having too few impressions. */
  belowMinimum: number;
  belowMinimumMissedClicks: number;
  /** Missed clicks on listed keywords that sit under an AI answer (seen or likely). */
  aiMissedClicks: number;
};

export type GapSettings = {
  /** How many queries the source returned, when only the ones in scope were stored. */
  totalQueries?: number;
  brandTerms: string[];
  /** Cost per click in US dollars, entered by the user. */
  cpc: number;
  /** How many months the export covers. */
  months: number;
  /** Keywords with fewer impressions than this stay in the totals but leave the fix list. */
  minImpressions?: number;
};

/** Ndumiso's rule on top of SOP-001: list keywords with at least 100 impressions. */
export const DEFAULT_MIN_IMPRESSIONS = 100;

export type GapAnalysis = {
  totalQueries: number;
  inScope: number;
  outOfScope: number;
  placeholders: number;
  nonBranded: GapGroup;
  branded: GapGroup;
  /** Non branded missed clicks per month. */
  missedClicksPerMonth: number;
  /** What those monthly missed clicks would cost in Google Ads, in USD. */
  adValuePerMonth: number;
  /** Whether any cost per click is known, typed or from Google Ads data. */
  hasCpc: boolean;
  /** Listed keywords priced with their own Google Ads cost per click. */
  cpcFromAds: number;
  fewKeywords: boolean;
  /** The site's own curve the benchmarks were mixed from. */
  curve: SiteCurve;
};

export const MAX_POSITION = 5;
export const MIN_KEYWORDS = 20;
export const MAX_ROWS = 25000;

/** The SOP-001 expected CTR by average position, or null when the query is out of scope. */
export function expectedCtr(position: number): number | null {
  if (!Number.isFinite(position) || position <= 0 || position > MAX_POSITION) return null;
  if (position < 2) return 0.28;
  if (position < 3) return 0.15;
  if (position < 4) return 0.11;
  if (position < 5) return 0.08;
  return 0.06;
}

// ---------------------------------------------------------------------------
// The blended benchmark (Ndumiso, 7 December 2026). AI answers now take clicks
// at the top positions, more on question searches, so the SOP table alone
// overstates missed clicks. Each keyword is measured against the site's own
// typical click through rate at that position (from the same report's
// keywords, brand searches left out, question searches on their own curve),
// mixed with the SOP table. The site's share grows with how many keywords it
// has there, up to 70%; the SOP table always keeps at least 30%, so a site
// whose titles are all weak cannot hide that from itself.

/** The most the site's own curve can count for. */
export const SITE_WEIGHT_MAX = 0.7;
/** Keywords at a position (of one kind) for the site's curve to count in full. */
export const SITE_FULL_KEYWORDS = 30;
/** Fewer keywords than this and the SOP table is used alone. */
export const SITE_MIN_KEYWORDS = 5;
/** Keywords with fewer impressions are too noisy to shape the site's curve. */
export const CURVE_MIN_IMPRESSIONS = 20;

/** Question style searches: the ones AI answers take over most. */
export function isQuestion(query: string): boolean {
  const q = query.trim().toLowerCase();
  return (
    /^(what|whats|what's|how|why|when|where|who|which|is|are|can|does|do|did|should|will|would|could)\b/.test(
      q,
    ) ||
    /\b(how to|what is|what are|meaning|definition|define|explained|vs|versus|difference between|examples?|guide|tutorial|ideas|tips)\b/.test(
      q,
    ) ||
    q.endsWith("?")
  );
}

/** The SOP table's brackets: 1, 2, 3, 4 and 5. */
function bracket(position: number): number {
  return Math.min(4, Math.max(0, Math.floor(position) - 1));
}

export type SiteCurve = Record<"question" | "other", Array<{ ctr: number | null; n: number }>>;

function median(list: number[]): number {
  const s = [...list].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** The site's typical click through rate at each position, for question searches and the rest. */
export function siteCurve(rows: QueryRow[], brandTerms: string[]): SiteCurve {
  const buckets = {
    question: Array.from({ length: 5 }, () => [] as number[]),
    other: Array.from({ length: 5 }, () => [] as number[]),
  };
  for (const r of rows) {
    if (expectedCtr(r.position) === null) continue;
    if (r.impressions < CURVE_MIN_IMPRESSIONS) continue;
    if (Math.abs(r.ctr - 0.025) < 0.00005) continue; // Search Console placeholder
    if (isBranded(r.query, brandTerms)) continue;
    buckets[isQuestion(r.query) ? "question" : "other"][bracket(r.position)]!.push(r.ctr);
  }
  const shape = (list: number[][]) =>
    list.map((b) => ({ ctr: b.length >= SITE_MIN_KEYWORDS ? median(b) : null, n: b.length }));
  return { question: shape(buckets.question), other: shape(buckets.other) };
}

/** The benchmark for one keyword: SOP table, site curve and how they are mixed. */
export function benchmarkFor(
  position: number,
  question: boolean,
  curve: SiteCurve | null,
): { expected: number; sop: number; site: number | null; weight: number } | null {
  const sop = expectedCtr(position);
  if (sop === null) return null;
  const cell = curve?.[question ? "question" : "other"][bracket(position)];
  if (!cell || cell.ctr === null) return { expected: sop, sop, site: null, weight: 0 };
  const weight = SITE_WEIGHT_MAX * Math.min(1, cell.n / SITE_FULL_KEYWORDS);
  return { expected: weight * cell.ctr + (1 - weight) * sop, sop, site: cell.ctr, weight };
}

/** What Google showed for a keyword at the last check (only the AI answer matters here). */
export type AiAnswerMap = Record<string, { aiOverview: boolean }>;

/** Whether a title rewrite can win this keyword's clicks back. */
export function rewriteable(row: Pick<ScoredRow, "aiAnswer">): boolean {
  return row.aiAnswer !== "seen";
}

function squash(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

export function parseBrandTerms(input: string): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const part of input.split(/[,\n]/)) {
    const term = part.trim().slice(0, 60);
    if (term.length < 2 || seen.has(squash(term))) continue;
    seen.add(squash(term));
    terms.push(term);
    if (terms.length >= 20) break;
  }
  return terms;
}

/** The main word of a domain, used as the default brand term. */
export function brandFromUrl(url: string): string {
  const host = url
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#:]/)[0];
  return host?.split(".")[0] ?? "";
}

export function isBranded(query: string, brandTerms: string[]): boolean {
  const q = squash(query);
  return brandTerms.some((term) => {
    const t = squash(term);
    return t.length >= 2 && q.includes(t);
  });
}

function scoreRow(row: QueryRow, curve: SiteCurve | null, serp?: AiAnswerMap): ScoredRow | null {
  const question = isQuestion(row.query);
  const b = benchmarkFor(row.position, question, curve);
  if (b === null) return null;
  const expected = Math.round(b.expected * 10000) / 10000;
  const missed = Math.max(0, Math.round((expected - row.ctr) * row.impressions));
  const seen = serp?.[row.query.toLowerCase()];
  return {
    ...row,
    expectedCtr: expected,
    missedClicks: missed,
    status: row.ctr < expected ? "underperforming" : "on-track",
    // Exactly 2.5% is a common Search Console placeholder, not a measured rate.
    placeholder: Math.abs(row.ctr - 0.025) < 0.00005,
    sopCtr: b.sop,
    siteCtr: b.site,
    siteWeight: Math.round(b.weight * 100) / 100,
    question,
    aiAnswer: seen
      ? seen.aiOverview
        ? "seen"
        : null
      : question && row.position < 3
        ? "likely"
        : null,
  };
}

function group(rows: ScoredRow[], minImpressions: number): GapGroup {
  const all = rows
    .filter((row) => row.status === "underperforming")
    .sort((a, b) => b.missedClicks - a.missedClicks || b.impressions - a.impressions);
  const underperforming = all.filter((row) => row.impressions >= minImpressions);
  const small = all.filter((row) => row.impressions < minImpressions);
  return {
    scored: rows,
    underperforming,
    missedClicks: all.reduce((sum, row) => sum + row.missedClicks, 0),
    belowMinimum: small.length,
    belowMinimumMissedClicks: small.reduce((sum, row) => sum + row.missedClicks, 0),
    aiMissedClicks: underperforming
      .filter((row) => row.aiAnswer)
      .reduce((sum, row) => sum + row.missedClicks, 0),
  };
}

/** Google Ads cost per click by lower case keyword, in USD (paid plans, from search volume data). */
export type CpcMap = Record<string, number>;

/**
 * Key in a CpcMap holding the site's estimated cost per click: the typical
 * Google Ads price of the searches the site ranks for that advertisers bid on.
 */
export const ESTIMATE_KEY = "*";

/** A keyword's own cost per click when known, then the typed average, then the site estimate. */
export function cpcFor(query: string, settings: GapSettings, cpcs?: CpcMap): number {
  const own = cpcs?.[query.toLowerCase()];
  if (typeof own === "number" && Number.isFinite(own) && own > 0) return own;
  if (Number.isFinite(settings.cpc) && settings.cpc > 0) return settings.cpc;
  const estimate = cpcs?.[ESTIMATE_KEY];
  return typeof estimate === "number" && Number.isFinite(estimate) && estimate > 0 ? estimate : 0;
}

/**
 * The volume weighted median cost per click of searches with a price: half the
 * search volume sits at or below it, so a few expensive terms cannot inflate it.
 */
export function typicalCpc(
  list: Array<{ cpc: number | null; volume: number | null }>,
): number | null {
  const priced = list
    .filter((k) => typeof k.cpc === "number" && k.cpc > 0)
    .map((k) => ({ cpc: k.cpc as number, w: Math.max(10, k.volume ?? 0) }))
    .sort((a, b) => a.cpc - b.cpc);
  if (priced.length < 3) return null;
  const total = priced.reduce((s, k) => s + k.w, 0);
  let run = 0;
  for (const k of priced) {
    run += k.w;
    if (run >= total / 2) return Math.round(k.cpc * 100) / 100;
  }
  return null;
}

export function analyse(
  rows: QueryRow[],
  settings: GapSettings,
  cpcs?: CpcMap,
  serp?: AiAnswerMap,
): GapAnalysis {
  const scored: ScoredRow[] = [];
  let outOfScope = 0;
  const curve = siteCurve(rows, settings.brandTerms);
  for (const row of rows) {
    const result = scoreRow(row, curve, serp);
    if (result) scored.push(result);
    else outOfScope += 1;
  }
  const brandedRows = scored.filter((row) => isBranded(row.query, settings.brandTerms));
  const nonBrandedRows = scored.filter((row) => !isBranded(row.query, settings.brandTerms));
  const min = settings.minImpressions ?? DEFAULT_MIN_IMPRESSIONS;
  const nonBranded = group(nonBrandedRows, min);
  const months = settings.months > 0 ? settings.months : 1;
  const missedClicksPerMonth = Math.round(nonBranded.missedClicks / months);
  const cpc = Number.isFinite(settings.cpc) && settings.cpc > 0 ? settings.cpc : 0;
  const ads = cpcs && Object.keys(cpcs).length ? cpcs : null;
  // With per keyword prices, each keyword's missed clicks are priced on their own.
  const adValue = ads
    ? Math.round(
        (nonBrandedRows
          .filter((row) => row.status === "underperforming")
          .reduce((sum, row) => sum + row.missedClicks * cpcFor(row.query, settings, ads), 0) /
          months) *
          100,
      ) / 100
    : Math.round(missedClicksPerMonth * cpc * 100) / 100;
  return {
    totalQueries: Math.max(rows.length, settings.totalQueries ?? 0),
    inScope: scored.length,
    outOfScope: Math.max(outOfScope, (settings.totalQueries ?? 0) - scored.length),
    placeholders: scored.filter((row) => row.placeholder).length,
    nonBranded,
    branded: group(brandedRows, min),
    missedClicksPerMonth,
    adValuePerMonth: adValue,
    hasCpc: cpc > 0 || ads !== null,
    cpcFromAds: ads
      ? nonBranded.underperforming.filter((row) => (ads[row.query.toLowerCase()] ?? 0) > 0).length
      : 0,
    fewKeywords: nonBrandedRows.length < MIN_KEYWORDS,
    curve,
  };
}

// ---------------------------------------------------------------------------
// Search Console export parsing

export class ExportError extends Error {}

/** Splits CSV text into rows, handling quotes, escaped quotes and new lines. */
export function parseCsv(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, "");
  const delimiter = detectDelimiter(input);
  const out: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i += 1;
      row.push(field);
      out.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field !== "" || row.length) {
    row.push(field);
    out.push(row);
  }
  return out.filter((r) => r.some((cell) => cell.trim() !== ""));
}

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const counts = [",", ";", "\t"].map((d) => [d, firstLine.split(d).length] as const);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0]![1] > 1 ? counts[0]![0] : ",";
}

function parseCount(value: string): number {
  const digits = value.replace(/[^\d]/g, "");
  return digits ? Number(digits) : NaN;
}

function parseDecimal(value: string): number {
  let v = value.replace(/[%\s\u00a0]/g, "");
  // "3,45" style decimals from some locales.
  if (/^\d+,\d+$/.test(v)) v = v.replace(",", ".");
  else v = v.replace(/,/g, "");
  return v === "" ? NaN : Number(v);
}

function parseRate(value: string): number {
  const n = parseDecimal(value);
  if (!Number.isFinite(n)) return NaN;
  return value.includes("%") || n > 1 ? n / 100 : n;
}

const HEADER_PATTERNS = {
  clicks: /click/i,
  impressions: /impression/i,
  ctr: /ctr/i,
  position: /position/i,
};

/** Reads the Queries export (Queries.csv) from Search Console. */
export function parseQueriesCsv(text: string): QueryRow[] {
  const table = parseCsv(text);
  if (table.length < 2) throw new ExportError("That file has no rows.");
  const header = table[0]!.map((cell) => cell.trim());
  if (/page/i.test(header[0] ?? "") && !/quer/i.test(header[0] ?? "")) {
    throw new ExportError(
      "This is the Pages export. Upload Queries.csv, or the whole zip file Search Console gave you.",
    );
  }
  const find = (pattern: RegExp, fallback: number) => {
    const index = header.findIndex((cell) => pattern.test(cell));
    return index >= 0 ? index : fallback;
  };
  const col = {
    query: 0,
    clicks: find(HEADER_PATTERNS.clicks, 1),
    impressions: find(HEADER_PATTERNS.impressions, 2),
    ctr: find(HEADER_PATTERNS.ctr, 3),
    position: find(HEADER_PATTERNS.position, 4),
  };
  const rows: QueryRow[] = [];
  for (const cells of table.slice(1)) {
    const query = (cells[col.query] ?? "").trim();
    const row: QueryRow = {
      query: query.slice(0, 300),
      clicks: parseCount(cells[col.clicks] ?? ""),
      impressions: parseCount(cells[col.impressions] ?? ""),
      ctr: parseRate(cells[col.ctr] ?? ""),
      position: parseDecimal(cells[col.position] ?? ""),
    };
    if (!query || ![row.clicks, row.impressions, row.ctr, row.position].every(Number.isFinite)) {
      continue;
    }
    rows.push(row);
    if (rows.length >= MAX_ROWS) break;
  }
  if (!rows.length) {
    throw new ExportError(
      "We could not find any queries in that file. Upload Queries.csv from the Search Console Performance report.",
    );
  }
  return rows;
}

/** Months covered, read from the Filters.csv in a Search Console zip. */
export function monthsFromFilters(text: string): number | null {
  const lower = text.toLowerCase();
  if (/28\s*days/.test(lower)) return 1;
  const match = lower.match(/(\d+)\s*months?/);
  if (match) return Math.min(16, Math.max(1, Number(match[1])));
  if (/7\s*days|24\s*hours/.test(lower)) return 0.25;
  return null;
}

/** Checks a row coming from the browser before it is stored. */
export function cleanRow(input: unknown): QueryRow | null {
  if (!input || typeof input !== "object") return null;
  const r = input as Record<string, unknown>;
  const query = typeof r["query"] === "string" ? r["query"].trim().slice(0, 300) : "";
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
  const row = {
    query,
    clicks: Math.max(0, Math.round(num(r["clicks"]))),
    impressions: Math.max(0, Math.round(num(r["impressions"]))),
    ctr: num(r["ctr"]),
    position: num(r["position"]),
  };
  if (!query || !Number.isFinite(row.clicks) || !Number.isFinite(row.impressions)) return null;
  if (!(row.ctr >= 0 && row.ctr <= 1) || !(row.position > 0 && row.position < 1000)) return null;
  return row;
}
