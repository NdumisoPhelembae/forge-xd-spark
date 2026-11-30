// Citation Readiness Assessment: fetching pages and storing results, per site.
// Pages are read in the browser (src/lib/citation.ts); the server fetches
// them, works out the score again from the cleaned scan and stores it.
import { exec, first, rows } from "./db.server";
import { fetchPublicPage, validateTarget } from "../page-fetch.server";
import {
  cleanAnswers,
  cleanHome,
  cleanPages,
  emptyAnswers,
  scoreCitation,
  type CitationAnswers,
  type CitationResult,
} from "../citation";
import { planFor, type PlanId } from "../plans";
import { activeSiteId } from "./sites.server";

export class CitationError extends Error {}

export const MAX_ARTICLES = 5;
export const RUNS_PER_DAY = 10;

export type CitationPage =
  | { url: string; kind: "home" | "article"; ok: true; html: string }
  | { url: string; kind: "home" | "article"; ok: false; error: string };

export type StoredCitation = {
  id: number;
  createdAt: string;
  answers: CitationAnswers;
  result: CitationResult;
};

export type CitationPoint = { id: number; createdAt: string; score: number };

export function citationAvailable(plan: PlanId): boolean {
  return planFor(plan).limits.citationPerMonth !== 0;
}

function hostOf(url: URL): string {
  return url.hostname.toLowerCase().replace(/^www\./, "");
}

async function siteFor(userId: number): Promise<{ id: number; url: string }> {
  const id = await activeSiteId(userId);
  const site = id
    ? await first<{ id: number; url: string }>("SELECT id, url FROM sites WHERE id = ?", [id])
    : null;
  if (!site) throw new CitationError("Add a site first.");
  return { id: Number(site.id), url: site.url };
}

/** Checks the article addresses belong to the site and returns the pages to read. */
export function pagesToRead(
  siteUrl: string,
  articles: string[],
): Array<{ url: string; kind: "home" | "article" }> {
  const home = new URL(`https://${siteUrl.replace(/^https?:\/\//, "").split("/")[0]}/`);
  const list: Array<{ url: string; kind: "home" | "article" }> = [{ url: home.href, kind: "home" }];
  const seen = new Set([home.href]);
  for (const raw of articles) {
    const typed = raw.trim();
    if (!typed) continue;
    let url: URL;
    try {
      url = validateTarget(/^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`);
    } catch {
      throw new CitationError(`"${typed.slice(0, 80)}" is not a valid web address.`);
    }
    if (hostOf(url) !== hostOf(home)) {
      throw new CitationError(
        `${url.hostname} is not part of ${hostOf(home)}. Use articles from this site.`,
      );
    }
    url.hash = "";
    if (url.pathname.replace(/\/+$/, "") === "") {
      throw new CitationError("The homepage is checked already. Add article addresses.");
    }
    if (seen.has(url.href)) continue;
    seen.add(url.href);
    list.push({ url: url.href, kind: "article" });
  }
  if (list.length < 2) throw new CitationError("Add at least one article address.");
  if (list.length > MAX_ARTICLES + 1)
    throw new CitationError(`Add up to ${MAX_ARTICLES} articles.`);
  return list;
}

export async function startCitation(
  user: { id: number; plan: PlanId },
  articles: string[],
): Promise<{ id: number; pages: CitationPage[] }> {
  if (!citationAvailable(user.plan))
    throw new CitationError("The Citation Readiness score is not included in your plan.");
  const site = await siteFor(user.id);
  const targets = pagesToRead(site.url, articles);
  const today = await first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM citation_assessments WHERE site_id = ? AND created_at > UTC_TIMESTAMP() - INTERVAL 1 DAY",
    [site.id],
  );
  if (Number(today?.n ?? 0) >= RUNS_PER_DAY) {
    throw new CitationError(
      `This site has had ${RUNS_PER_DAY} assessments in the last 24 hours. Try again tomorrow.`,
    );
  }
  // Free 1 and Starter 4 a month; given back if the pages cannot be read.
  const monthly = planFor(user.plan).limits.citationPerMonth;
  const { consume, refund } = await import("./usage.server");
  if (monthly !== null && !(await consume(user.id, "citation", monthly)).allowed) {
    throw new CitationError(
      `Your plan includes ${monthly} Citation Readiness assessment${monthly === 1 ? "" : "s"} a month. More are available on the 1st.`,
    );
  }
  const giveBack = async () => {
    if (monthly !== null) await refund(user.id, "citation");
  };
  const pages = await Promise.all(
    targets.map(async (t): Promise<CitationPage> => {
      const page = await fetchPublicPage(t.url, { checkOgImage: false });
      return page.ok
        ? { url: page.url, kind: t.kind, ok: true, html: page.html }
        : { url: t.url, kind: t.kind, ok: false, error: page.error };
    }),
  );
  if (!pages[0]?.ok || !pages.some((p) => p.ok && p.kind === "article")) await giveBack();
  if (!pages[0]?.ok) {
    throw new CitationError(
      `The homepage could not be loaded: ${pages[0] && !pages[0].ok ? pages[0].error : "unknown error"}`,
    );
  }
  if (!pages.some((p) => p.ok && p.kind === "article")) {
    throw new CitationError(
      "None of the articles could be loaded. Check the addresses and try again.",
    );
  }
  const inserted = await exec("INSERT INTO citation_assessments (user_id, site_id) VALUES (?, ?)", [
    user.id,
    site.id,
  ]);
  return { id: Number(inserted.insertId), pages };
}

/** Scores the browser's scan with the answers and stores the result. */
export async function saveCitation(
  user: { id: number; plan: PlanId },
  id: number,
  input: { pages: unknown; home: unknown; answers: unknown },
): Promise<StoredCitation> {
  if (!Number.isInteger(id)) throw new CitationError("That assessment was not found.");
  const row = await first<{ id: number; created_at: Date | string }>(
    "SELECT id, created_at FROM citation_assessments WHERE id = ? AND user_id = ? AND result IS NULL",
    [id, user.id],
  );
  if (!row) throw new CitationError("That assessment was not found or is already saved.");
  const pages = cleanPages(input.pages);
  if (!pages.some((p) => p.kind === "home"))
    throw new CitationError("The homepage scan is missing.");
  const answers = cleanAnswers(input.answers);
  const result = scoreCitation(pages, cleanHome(input.home), answers);
  await exec(
    "UPDATE citation_assessments SET answers = ?, result = ? WHERE id = ? AND user_id = ?",
    [JSON.stringify(answers), JSON.stringify(result), id, user.id],
  );
  return { id, createdAt: new Date(row.created_at).toISOString(), answers, result };
}

type Row = { id: number; answers: string | null; result: string | null; created_at: Date | string };

function parse(row: Row): StoredCitation | null {
  try {
    const result = JSON.parse(row.result ?? "null") as CitationResult | null;
    if (!result || typeof result.score !== "number") return null;
    return {
      id: Number(row.id),
      createdAt: new Date(row.created_at).toISOString(),
      answers: cleanAnswers(JSON.parse(row.answers ?? "null")),
      result,
    };
  } catch {
    return null;
  }
}

export async function latestCitation(
  userId: number,
  siteId?: number | null,
): Promise<StoredCitation | null> {
  const site = siteId ?? (await activeSiteId(userId));
  if (!site) return null;
  const row = await first<Row>(
    `SELECT id, answers, result, created_at FROM citation_assessments
      WHERE user_id = ? AND site_id = ? AND result IS NOT NULL ORDER BY id DESC LIMIT 1`,
    [userId, site],
  );
  return row ? parse(row) : null;
}

/** Earlier scores for the active site, newest first, to show progress. */
export async function citationHistory(userId: number, limit = 24): Promise<CitationPoint[]> {
  const site = await activeSiteId(userId);
  if (!site) return [];
  const list = await rows<Row>(
    `SELECT id, answers, result, created_at FROM citation_assessments
      WHERE user_id = ? AND site_id = ? AND result IS NOT NULL ORDER BY id DESC LIMIT ?`,
    [userId, site, limit],
  );
  return list
    .map(parse)
    .filter((c): c is StoredCitation => c !== null)
    .map((c) => ({ id: c.id, createdAt: c.createdAt, score: c.result.score }));
}

export { emptyAnswers };
