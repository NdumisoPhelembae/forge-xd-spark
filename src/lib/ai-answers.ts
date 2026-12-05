// AI answer tracking (Ndumiso, 4 December 2026). Weekly: the questions a site
// tracks go to ChatGPT and Gemini as people see them in the apps, and to
// Google's AI Mode, and each answer is checked for a citation of the site, a
// mention of the brand, the sites cited instead and the searches the AI ran.
// Monthly: what ChatGPT, Claude and Gemini know about the brand from training
// alone, with web search off. Pure, safe on client and server.
import type { PlanId } from "./plans";
import { isBranded } from "./visibility-gap";

export type Platform = "chatgpt" | "gemini" | "ai_mode";
export type KnownModel = "chatgpt" | "claude" | "gemini";

export const PLATFORM_NAME: Record<Platform, string> = {
  chatgpt: "ChatGPT",
  gemini: "Gemini",
  ai_mode: "Google AI Mode",
};
export const MODEL_NAME: Record<KnownModel, string> = {
  chatgpt: "ChatGPT",
  claude: "Claude",
  gemini: "Gemini",
};

/** Questions tracked per site (Ndumiso: 10, 25 and 50; Agency 30 from 5 December 2026). */
export const QUESTION_LIMIT: Record<PlanId, number> = {
  free: 0,
  starter: 10,
  pro: 25,
  agency: 30,
  enterprise: 30,
};

export function platformsFor(plan: PlanId): Platform[] {
  if (plan === "free") return [];
  return plan === "starter" ? ["chatgpt", "gemini"] : ["chatgpt", "gemini", "ai_mode"];
}

/** The monthly "what AI knows about you" check is on Pro and above. */
export function knownFor(plan: PlanId): boolean {
  return plan === "pro" || plan === "agency" || plan === "enterprise";
}

export const KNOWN_MODELS: KnownModel[] = ["chatgpt", "claude", "gemini"];

/** Monday of the week, as YYYY-MM-DD in UTC. */
export function weekOf(date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

/** A host without scheme, www or path, lower case. */
export function siteHost(url: string): string {
  const raw = url.trim().toLowerCase();
  try {
    return new URL(raw.includes("://") ? raw : `https://${raw}`).hostname.replace(/^www\./, "");
  } catch {
    return raw.replace(/^www\./, "").split("/")[0] ?? raw;
  }
}

/** Whether a domain or URL belongs to the host, subdomains included. */
export function sameSite(domainOrUrl: string, host: string): boolean {
  if (!domainOrUrl || !host) return false;
  const d = siteHost(domainOrUrl);
  return d === host || d.endsWith(`.${host}`);
}

export type Source = { url: string; domain: string; title: string };

export type ParsedAnswer = {
  answer: string;
  sources: Source[];
  brands: string[];
  fanout: string[];
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

function source(v: unknown): Source | null {
  const s = obj(v);
  const url = str(s["url"], 600);
  const domain = str(s["domain"], 200) || (url ? siteHost(url) : "");
  if (!url && !domain) return null;
  return { url, domain: siteHost(domain), title: str(s["title"], 200) };
}

function uniqueSources(list: Array<Source | null>): Source[] {
  const seen = new Set<string>();
  const out: Source[] = [];
  for (const s of list) {
    if (!s) continue;
    const key = s.url || s.domain;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= 20) break;
  }
  return out;
}

function fanoutList(v: unknown): string[] {
  const out: string[] = [];
  for (const f of arr(v)) {
    const q =
      typeof f === "string" ? f : str(obj(f)["query"], 200) || str(obj(f)["keyword"], 200) || "";
    const clean = q.trim().toLowerCase().slice(0, 200);
    if (clean && !out.includes(clean)) out.push(clean);
    if (out.length >= 15) break;
  }
  return out;
}

/** One ChatGPT or Gemini answer from the LLM Scraper (advanced result). */
export function parseScraper(result: unknown): ParsedAnswer {
  const r = obj(result);
  let answer = str(r["markdown"], 8000);
  if (!answer)
    answer = arr(r["items"])
      .map((i) => str(obj(i)["markdown"], 4000))
      .filter(Boolean)
      .join("\n\n")
      .slice(0, 8000);
  const brands: string[] = [];
  for (const b of arr(r["brand_entities"])) {
    const t = str(obj(b)["title"], 120).trim();
    if (t && !brands.includes(t)) brands.push(t);
    for (const u of arr(obj(b)["urls"])) {
      const d = str(obj(u)["domain"], 200);
      if (d && !brands.includes(siteHost(d))) brands.push(siteHost(d));
    }
  }
  return {
    answer,
    sources: uniqueSources(arr(r["sources"]).map(source)),
    brands: brands.slice(0, 20),
    fanout: fanoutList(r["fan_out_queries"]),
  };
}

/** Google AI Mode: the AI answer and the references it cites. */
export function parseAiMode(result: unknown): ParsedAnswer {
  const r = obj(result);
  const texts: string[] = [];
  const refs: Array<Source | null> = [];
  const walk = (item: unknown, depth: number) => {
    if (depth > 4) return;
    const i = obj(item);
    for (const ref of arr(i["references"])) refs.push(source(ref));
    for (const child of arr(i["items"])) walk(child, depth + 1);
    for (const child of arr(i["components"])) walk(child, depth + 1);
  };
  for (const item of arr(r["items"])) {
    const i = obj(item);
    if (i["type"] !== "ai_overview") continue;
    const md = str(i["markdown"], 8000);
    if (md) texts.push(md);
    walk(i, 0);
  }
  return {
    answer: texts.join("\n\n").slice(0, 8000),
    sources: uniqueSources(refs),
    brands: [],
    fanout: [],
  };
}

export type Judged = { cited: boolean; citeRank: number | null; named: boolean };

/** Whether the answer cites the site, where, and whether it names the brand. */
export function judgeAnswer(p: ParsedAnswer, host: string, brandTerms: string[]): Judged {
  const at = p.sources.findIndex((s) => sameSite(s.url || s.domain, host));
  const named =
    (brandTerms.length > 0 && isBranded(p.answer, brandTerms)) ||
    p.brands.some((b) => sameSite(b, host) || (brandTerms.length > 0 && isBranded(b, brandTerms)));
  return { cited: at >= 0, citeRank: at >= 0 ? at + 1 : null, named };
}

const NOT_ASKED =
  /\b(pdf|download|login|log in|sign in|signup|sign up|apk|app download|free download)\b/i;

const QUESTION = /^(what|how|why|which|who|where|when|is|are|can|should|does|do|best|top)\b/i;

/**
 * Questions to suggest from the site's own searches: question searches
 * first, by impressions, then the top keywords. Brand searches are left out.
 */
export function suggestQuestions(
  rows: Array<{ query: string; impressions: number }>,
  brandTerms: string[],
  existing: string[],
  limit = 20,
): string[] {
  // Two wordings of one question count once: case, articles and the question mark are ignored.
  const key = (q: string) =>
    q
      .toLowerCase()
      .replace(/[?.!]/g, "")
      .replace(/\b(a|an|the)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const have = new Set(existing.map(key));
  const clean = rows
    .filter((r) => r.query && !isBranded(r.query, brandTerms))
    // Searches for a file or an account are not questions anyone asks an AI.
    .filter((r) => !NOT_ASKED.test(r.query))
    .filter((r) => r.query.split(/\s+/).length >= 2 && r.query.length <= 120)
    .sort((a, b) => b.impressions - a.impressions);
  const out: string[] = [];
  const add = (q: string) => {
    const k = key(q);
    if (!k || have.has(k)) return;
    have.add(k);
    out.push(q.trim());
  };
  for (const r of clean) if (QUESTION.test(r.query)) add(asQuestion(r.query));
  for (const r of clean)
    if (out.length < limit && !QUESTION.test(r.query)) add(asQuestion(r.query));
  return out.slice(0, limit);
}

/** A search turned into the way people ask an AI assistant. */
export function asQuestion(query: string): string {
  const q = query.trim().replace(/\s+/g, " ");
  if (!q) return q;
  if (/^(best|top)\b/i.test(q)) return `What are the ${q.toLowerCase()}?`;
  if (QUESTION.test(q)) {
    const s = q.charAt(0).toUpperCase() + q.slice(1);
    return s.endsWith("?") ? s : `${s}?`;
  }
  return `What should I know about ${q.toLowerCase()}?`;
}

const UNSURE =
  /\b(not (familiar|aware)|no (specific |reliable |verified |detailed )?information|(don't|do not|doesn't) (have|know)|unable to (find|verify|confirm)|couldn't find|could not find|not sure (what|who)|isn't (widely|well) known|not a (widely|well) known|no record)\b/i;

/** Whether a model's answer, from training alone, shows it knows the brand. */
export function knowsBrand(answer: string, brandTerms: string[], host: string): boolean {
  if (!answer.trim()) return false;
  const mentions =
    (brandTerms.length > 0 && isBranded(answer, brandTerms)) || answer.toLowerCase().includes(host);
  if (!mentions) return false;
  // Mentioning the name while saying it does not know it is not knowing it.
  return !UNSURE.test(answer.slice(0, 600));
}

/** The questions for the monthly known check. */
export function knownQuestions(brand: string, host: string, firstTracked: string | null): string[] {
  const out = [`What is ${brand}?`, `What can you tell me about ${host}?`];
  if (firstTracked) out.push(firstTracked);
  return out;
}

/**
 * The model to ask for the known check: the newest mid-tier model that the
 * standard queue takes, falling back to the first one listed.
 */
export function chooseModel(
  provider: KnownModel,
  models: Array<{ name: string; taskPost: boolean }>,
): string | null {
  const usable = models.filter((m) => m.taskPost).map((m) => m.name);
  if (!usable.length) return null;
  const prefer: Record<KnownModel, RegExp> = {
    chatgpt: /^gpt-(\d+(?:\.\d+)?)(?:-mini)?$/,
    claude: /^claude-sonnet-(\d+(?:-\d+)?)$/,
    gemini: /^gemini-(\d+(?:\.\d+)?)-flash$/,
  };
  const version = (name: string) => {
    const m = prefer[provider].exec(name);
    if (!m) return null;
    return Number(m[1]!.replace("-", "."));
  };
  const ranked = usable
    .map((name) => ({ name, v: version(name), mini: name.endsWith("-mini") }))
    .filter((m) => m.v !== null)
    // Newest first; for ChatGPT the full model before its mini at the same version.
    .sort((a, b) => b.v! - a.v! || Number(a.mini) - Number(b.mini));
  return ranked[0]?.name ?? usable[0]!;
}

/** Competitor brands named in a text, by the first label of each competitor's domain. */
export function namedCompetitors(text: string, competitors: string[]): string[] {
  const lower = text.toLowerCase();
  return competitors.filter((c) => {
    const label = siteHost(c).split(".")[0] ?? "";
    return label.length >= 3 && (lower.includes(label) || lower.includes(siteHost(c)));
  });
}
