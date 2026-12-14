// Weekly indexing check with Search Console's URL Inspection API: is each
// important page in Google's index, and if not, why. Free, part of the
// Search Console API, with the same read only permission; Google allows 2,000
// inspections a day per property, and we use at most 150 a week per site.
// Pages come from the latest trends pull (src/lib/seo-insights.ts,
// pagesToInspect). Starter and above with Search Console. Server only.
import { createHash } from "node:crypto";
import { exec, first, rows } from "./db.server";
import { PLANS } from "../plans";
import { indexIssue, type Inspection } from "../seo-insights";
import { accessTokenFor, GscError } from "./search-console.server";
import { latestTrends, trendsAvailable } from "./gsc-trends.server";

export const INSPECT_DAYS = 7;
const ENDPOINT = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";

const hash = (url: string) => createHash("sha256").update(url).digest("hex");

type Raw = {
  inspectionResult?: {
    indexStatusResult?: {
      verdict?: string;
      coverageState?: string;
      robotsTxtState?: string;
      lastCrawlTime?: string;
      googleCanonical?: string;
      userCanonical?: string;
    };
  };
};

/** One page's index status from Google. */
export async function inspect(
  userId: number,
  property: string,
  url: string,
  fetcher: typeof fetch = fetch,
): Promise<Omit<Inspection, "checkedAt">> {
  const token = await accessTokenFor(userId, fetcher);
  const response = await fetcher(ENDPOINT, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ inspectionUrl: url, siteUrl: property, languageCode: "en-US" }),
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 401) throw new GscError("Please reconnect Search Console.", "reconnect");
  if (response.status === 403)
    throw new GscError("No access to that Search Console property.", "no_property");
  if (response.status === 429)
    throw new GscError("Google's daily inspection limit was reached.", "limit");
  if (!response.ok) throw new GscError(`Search Console answered ${response.status}.`, "failed");
  const r = ((await response.json()) as Raw).inspectionResult?.indexStatusResult ?? {};
  return {
    url,
    verdict: String(r.verdict ?? "VERDICT_UNSPECIFIED").slice(0, 20),
    coverage: String(r.coverageState ?? "").slice(0, 200),
    robots: r.robotsTxtState ? String(r.robotsTxtState).slice(0, 40) : null,
    lastCrawl: r.lastCrawlTime ?? null,
    googleCanonical: r.googleCanonical ?? null,
    userCanonical: r.userCanonical ?? null,
  };
}

/** Inspects a site's chosen pages and stores the results. */
export async function inspectSite(
  userId: number,
  siteId: number,
  fetcher: typeof fetch = fetch,
): Promise<number> {
  const site = await first<{ gsc_property: string | null }>(
    "SELECT gsc_property FROM sites WHERE id = ? AND user_id = ?",
    [siteId, userId],
  );
  if (!site?.gsc_property) return 0;
  const urls = (await latestTrends(siteId))?.trends.inspect ?? [];
  let done = 0;
  let notIndexed = 0;
  for (const url of urls) {
    let result;
    try {
      result = await inspect(userId, site.gsc_property, url, fetcher);
    } catch (error) {
      // Stop on lost access or the daily limit; skip a single failed page.
      if (error instanceof GscError && error.code !== "failed") break;
      continue;
    }
    done += 1;
    if (indexIssue(result)) notIndexed += 1;
    await exec(
      `INSERT INTO url_inspections (site_id, url_hash, url, verdict, coverage, robots, last_crawl, google_canonical, user_canonical, checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE verdict = VALUES(verdict), coverage = VALUES(coverage), robots = VALUES(robots),
         last_crawl = VALUES(last_crawl), google_canonical = VALUES(google_canonical),
         user_canonical = VALUES(user_canonical), checked_at = VALUES(checked_at)`,
      [
        siteId,
        hash(url),
        url,
        result.verdict,
        result.coverage,
        result.robots,
        result.lastCrawl ? new Date(result.lastCrawl) : null,
        result.googleCanonical,
        result.userCanonical,
      ],
    );
  }
  if (done > 0) {
    // Pages no longer on the list are dropped so the summary stays current.
    await exec(
      "DELETE FROM url_inspections WHERE site_id = ? AND checked_at < UTC_TIMESTAMP() - INTERVAL 1 DAY",
      [siteId],
    );
    await exec(
      `INSERT INTO inspection_runs (site_id, checked, not_indexed, previous_not_indexed, finished_at)
       VALUES (?, ?, ?, NULL, UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE previous_not_indexed = not_indexed, checked = VALUES(checked),
         not_indexed = VALUES(not_indexed), finished_at = VALUES(finished_at)`,
      [siteId, done, notIndexed],
    );
  }
  return done;
}

/** Weekly, a few sites an hour, for sites whose trends have a page list. */
export async function inspectDue(batch = 3, fetcher: typeof fetch = fetch): Promise<void> {
  const { backOff, clearBackOff, notBackedOff } = await import("./job-backoff.server");
  const skip = notBackedOff("inspect", "s.id");
  // The indexing check stays on paid plans: other plans are left out here, so
  // they never take a slot.
  const plans = Object.values(PLANS)
    .filter((p) => p.limits.cannibalisation)
    .map((p) => p.id);
  const due = await rows<{ id: number; user_id: number; plan: string }>(
    `SELECT s.id, s.user_id, u.plan FROM sites s
       JOIN users u ON u.id = s.user_id
       JOIN gsc_trends t ON t.site_id = s.id
       LEFT JOIN inspection_runs r ON r.site_id = s.id
       ${skip.join}
      WHERE s.gsc_property IS NOT NULL AND u.plan IN (?) AND ${skip.where}
        AND (r.finished_at IS NULL OR r.finished_at < UTC_TIMESTAMP() - INTERVAL ? DAY)
      ORDER BY r.finished_at IS NOT NULL, r.finished_at
      LIMIT ?`,
    [plans, INSPECT_DAYS, batch],
  );
  for (const d of due) {
    const done = await inspectSite(Number(d.user_id), Number(d.id), fetcher).catch((error) => {
      if (!(error instanceof GscError)) console.error("URL inspection failed:", error);
      return 0;
    });
    // Nothing inspected (lost access, the daily limit, no pages): try this site later.
    if (done > 0) await clearBackOff("inspect", Number(d.id));
    else await backOff("inspect", Number(d.id));
  }
}

export type IndexingState = {
  checked: number;
  indexed: number;
  notIndexed: number;
  previousNotIndexed: number | null;
  checkedOn: string;
  /** Pages with a problem, most serious first. */
  problems: Array<Inspection & { issue: NonNullable<ReturnType<typeof indexIssue>> }>;
};

export async function indexingFor(siteId: number): Promise<IndexingState | null> {
  const run = await first<{
    checked: number;
    not_indexed: number;
    previous_not_indexed: number | null;
    finished_at: Date | string;
  }>(
    "SELECT checked, not_indexed, previous_not_indexed, finished_at FROM inspection_runs WHERE site_id = ?",
    [siteId],
  );
  if (!run) return null;
  const list = await rows<{
    url: string;
    verdict: string;
    coverage: string;
    robots: string | null;
    last_crawl: Date | string | null;
    google_canonical: string | null;
    user_canonical: string | null;
    checked_at: Date | string;
  }>(
    `SELECT url, verdict, coverage, robots, last_crawl, google_canonical, user_canonical, checked_at
       FROM url_inspections WHERE site_id = ? AND verdict <> 'PASS'`,
    [siteId],
  );
  const problems = list
    .map((r) => {
      const item: Inspection = {
        url: r.url,
        verdict: r.verdict,
        coverage: r.coverage,
        robots: r.robots,
        lastCrawl: r.last_crawl ? new Date(r.last_crawl).toISOString() : null,
        googleCanonical: r.google_canonical,
        userCanonical: r.user_canonical,
        checkedAt: new Date(r.checked_at).toISOString(),
      };
      const issue = indexIssue(item);
      return issue ? { ...item, issue } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort(
      (a, b) => Number(b.issue.serious) - Number(a.issue.serious) || a.url.localeCompare(b.url),
    );
  return {
    checked: Number(run.checked),
    indexed: Number(run.checked) - Number(run.not_indexed),
    notIndexed: Number(run.not_indexed),
    previousNotIndexed: run.previous_not_indexed === null ? null : Number(run.previous_not_indexed),
    checkedOn: new Date(run.finished_at).toISOString(),
    problems,
  };
}
