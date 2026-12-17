// Site audit (SEO Audit SOP): crawls a site in the background, checks page
// speed on a sample, and stores the SEO Audit Action Memo. Pro and above,
// per site. Server only.
import { exec, first, rows } from "./db.server";
import { fetchOnce, fetchPublicPage } from "../page-fetch.server";
import {
  analyseCrawl,
  builtInSkip,
  canStartCrawl,
  crawlable,
  crawlDelayMs,
  crawlTimeBudgetMs,
  matchesSkip,
  nextPace,
  startPace,
  parsePage,
  parseRobots,
  robotsAllows,
  sameSite,
  withSpeed,
  type AuditResult,
  type CrawledPage,
  type RobotsRules,
  type SpeedResult,
} from "../site-audit";
import { planFor, type PlanId } from "../plans";
import { activeSiteId } from "./sites.server";

export class AuditError extends Error {}

const CONCURRENCY = 4;
const DELAY_MS = 150;
/** A crawl with no heartbeat for this long was cut off by a restart. */
const STALE_MINUTES = 15;
/** Links kept per page for the internal link map. */
const MAX_OUTLINKS = 300;
const MAX_LINKED_FROM = 10;
const SPEED_DAYS = 28;
const SPEED_PAGES = 10;
const MAX_PARALLEL_CRAWLS = 2;

type User = { id: number; plan: PlanId };
export type Deps = {
  fetchOnce: typeof fetchOnce;
  fetchPage: typeof fetchPublicPage;
  fetch: typeof fetch;
};
const defaultDeps: Deps = { fetchOnce, fetchPage: fetchPublicPage, fetch };

export type CrawlStatus = "queued" | "running" | "done" | "failed";

export type CrawlSummary = {
  id: number;
  status: CrawlStatus;
  pagesDone: number;
  pageLimit: number;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
};

export type StoredAudit = CrawlSummary & { siteUrl: string; result: AuditResult };

export function auditAvailable(plan: PlanId): boolean {
  return planFor(plan).limits.siteAudit;
}

async function siteFor(user: User): Promise<{ id: number; url: string }> {
  if (!auditAvailable(user.plan)) throw new AuditError("The site audit is on Pro and above.");
  const id = await activeSiteId(user.id);
  const site = id
    ? await first<{ id: number; url: string }>("SELECT id, url FROM sites WHERE id = ?", [id])
    : null;
  if (!site) throw new AuditError("Add a site first.");
  return { id: Number(site.id), url: site.url };
}

/**
 * Crawls started this calendar month (UTC) for a site address in an account;
 * failed ones do not count. Counted from crawl_usage, which outlives the site,
 * so deleting and adding the site again does not reset the allowance.
 */
export async function crawlsThisMonth(userId: number, siteUrl: string): Promise<number> {
  const row = await first<{ n: number }>(
    `SELECT COUNT(*) AS n FROM crawl_usage u
       LEFT JOIN site_crawls c ON c.id = u.crawl_id
      WHERE u.user_id = ? AND u.url = ? AND (c.id IS NULL OR c.status <> 'failed')
        AND u.created_at >= DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-01')`,
    [userId, siteUrl.slice(0, 255)],
  );
  return Number(row?.n ?? 0);
}

export async function startCrawl(user: User, deps: Deps = defaultDeps): Promise<number> {
  const site = await siteFor(user);
  const limits = planFor(user.plan).limits;
  const busy = await first(
    "SELECT id FROM site_crawls WHERE site_id = ? AND status IN ('queued', 'running')",
    [site.id],
  );
  if (busy) throw new AuditError("A crawl of this site is already running.");
  if ((await crawlsThisMonth(user.id, site.url)) >= limits.crawlsPerMonth) {
    throw new AuditError(
      `You have used all ${limits.crawlsPerMonth} crawls for this site this month. They reset on the 1st.`,
    );
  }
  const result = await exec(
    "INSERT INTO site_crawls (user_id, site_id, page_limit) VALUES (?, ?, ?)",
    [user.id, site.id, limits.crawlPagesPerCrawl],
  );
  await exec("INSERT INTO crawl_usage (crawl_id, user_id, url) VALUES (?, ?, ?)", [
    result.insertId,
    user.id,
    site.url.slice(0, 255),
  ]);
  await (await import("./activity.server")).logAction(user.id, "crawl_started");
  void runQueue(deps);
  return Number(result.insertId);
}

// ---------- queue ----------

/** Crawls running in this process, with their size. */
const running = new Map<number, number>();

async function heapUsedRatio(): Promise<number> {
  const v8 = await import("node:v8");
  const h = v8.getHeapStatistics();
  return h.used_heap_size / h.heap_size_limit;
}

/**
 * Picks up queued crawls, oldest first. At most two run together and only one
 * of them large (over 500 pages), so big crawls never stack up on the server;
 * none starts while memory is already well used. A small crawl may go ahead of
 * a large one that has to wait.
 */
export async function runQueue(deps: Deps = defaultDeps): Promise<void> {
  for (;;) {
    if (running.size >= MAX_PARALLEL_CRAWLS) return;
    const heap = await heapUsedRatio();
    const queued = await rows<{ id: number; page_limit: number }>(
      "SELECT id, page_limit FROM site_crawls WHERE status = 'queued' ORDER BY id LIMIT 20",
    );
    const now = [...running.values()].map((pageLimit) => ({ pageLimit }));
    const next = queued.find((q) =>
      canStartCrawl(now, { pageLimit: Number(q.page_limit) }, heap, MAX_PARALLEL_CRAWLS),
    );
    if (!next) return;
    const claimed = await exec(
      "UPDATE site_crawls SET status = 'running', started_at = UTC_TIMESTAMP(), heartbeat_at = UTC_TIMESTAMP() WHERE id = ? AND status = 'queued'",
      [next.id],
    );
    if (claimed.affectedRows === 0) continue;
    running.set(Number(next.id), Number(next.page_limit));
    void crawlSite(Number(next.id), deps)
      .catch(async (error: unknown) => {
        const { alert } = await import("./mail.server");
        await alert("crawl_failed", "A site audit crawl failed", error);
        await exec(
          "UPDATE site_crawls SET status = 'failed', error = ?, finished_at = UTC_TIMESTAMP() WHERE id = ?",
          [
            "The crawl stopped unexpectedly. It does not count towards your monthly crawls.",
            next.id,
          ],
        ).catch(() => undefined);
      })
      .finally(() => {
        running.delete(Number(next.id));
        void runQueue(deps);
      });
  }
}

// ---------- pages not meant for search (8 December 2026) ----------

/** The patterns a site's users marked as not meant for search. */
export async function skipPatterns(siteId: number): Promise<string[]> {
  const list = await rows<{ pattern: string }>(
    "SELECT pattern FROM audit_skips WHERE site_id = ? ORDER BY created_at",
    [siteId],
  ).catch(() => []);
  return list.map((r) => r.pattern);
}

/** Runs the skips again on the site's latest audit, so every tab and report sees them. */
export async function refilterLatest(siteId: number): Promise<void> {
  const row = await first<{ id: number; result: string }>(
    "SELECT id, result FROM site_crawls WHERE site_id = ? AND status = 'done' AND result IS NOT NULL ORDER BY id DESC LIMIT 1",
    [siteId],
  );
  if (!row) return;
  const { applySkips } = await import("../site-audit");
  const result = applySkips(JSON.parse(row.result) as AuditResult, await skipPatterns(siteId));
  await exec("UPDATE site_crawls SET result = ? WHERE id = ?", [JSON.stringify(result), row.id]);
}

/** Marks pages as not meant for search, or brings them back (remove). */
export async function setSkip(user: User, pattern: string, remove = false): Promise<void> {
  const site = await siteFor(user);
  const { validSkipPattern } = await import("../site-audit");
  const p = pattern.trim();
  if (!validSkipPattern(p)) throw new AuditError("Choose a page address, not the whole site.");
  if (remove) await exec("DELETE FROM audit_skips WHERE site_id = ? AND pattern = ?", [site.id, p]);
  else {
    const n = await first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM audit_skips WHERE site_id = ?",
      [site.id],
    );
    if (Number(n?.n ?? 0) >= 100) throw new AuditError("You can skip up to 100 patterns per site.");
    await exec(
      "INSERT IGNORE INTO audit_skips (site_id, pattern, created_by, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP())",
      [site.id, p, user.id],
    );
  }
  await refilterLatest(site.id);
}

let skipsApplied = false;
/**
 * Once per database: runs the built-in skips over every site's latest audit, so
 * audits from before 8 December 2026 drop cart, checkout and paginated pages too.
 */
export async function applySkipsOnce(): Promise<void> {
  if (skipsApplied) return;
  skipsApplied = true;
  const marker = "js_057_audit_skips_refilter";
  if (await first("SELECT id FROM schema_migrations WHERE id = ?", [marker])) return;
  const sites = await rows<{ site_id: number }>(
    "SELECT DISTINCT site_id FROM site_crawls WHERE status = 'done' AND result IS NOT NULL",
  );
  for (const s of sites)
    await refilterLatest(Number(s.site_id)).catch((error) =>
      console.error("Applying audit skips failed for site", s.site_id, error),
    );
  await exec("INSERT IGNORE INTO schema_migrations (id) VALUES (?)", [marker]);
}

/**
 * Crawls cut off by a restart go back in the queue. A long crawl that is still
 * working keeps its heartbeat fresh, and one running in this process is never
 * touched, so a big crawl is not started twice.
 */
export async function recoverCrawls(): Promise<void> {
  const mine = [...running.keys()];
  await exec(
    `UPDATE site_crawls SET status = 'queued', pages_done = 0
      WHERE status = 'running'
        AND COALESCE(heartbeat_at, started_at) < UTC_TIMESTAMP() - INTERVAL ? MINUTE
        ${mine.length ? `AND id NOT IN (${mine.map(() => "?").join(",")})` : ""}`,
    [STALE_MINUTES, ...mine],
  );
}

// ---------- crawling ----------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function crawlSite(crawlId: number, deps: Deps = defaultDeps): Promise<void> {
  const crawl = await first<{ user_id: number; site_id: number; page_limit: number }>(
    "SELECT user_id, site_id, page_limit FROM site_crawls WHERE id = ?",
    [crawlId],
  );
  if (!crawl) return;
  const site = await first<{ id: number; url: string }>("SELECT id, url FROM sites WHERE id = ?", [
    crawl.site_id,
  ]);
  if (!site) return;
  const userId = Number(crawl.user_id);
  const limit = Number(crawl.page_limit);
  const host = site.url
    .replace(/^https?:\/\//, "")
    .split("/")[0]!
    .toLowerCase()
    .replace(/^www\./, "");
  const started = Date.now();

  // The address the site actually answers on (https, with or without www).
  let homeUrl = `https://${host}/`;
  for (let hop = 0; hop < 3; hop++) {
    const res = await deps.fetchOnce(homeUrl);
    if (
      res.ok &&
      res.status >= 300 &&
      res.status < 400 &&
      res.location &&
      sameSite(res.location, host)
    ) {
      homeUrl = res.location;
      continue;
    }
    break;
  }
  const origin = new URL(homeUrl).origin;

  let rules: RobotsRules = { allow: [], disallow: [] };
  let robotsNote = "No robots.txt found, so every page may be crawled.";
  let robotsDelay = 0;
  const robots = await deps.fetchOnce(`${origin}/robots.txt`);
  if (robots.ok && robots.status >= 200 && robots.status < 300) {
    rules = parseRobots(robots.body);
    robotsDelay = crawlDelayMs(robots.body);
    robotsNote = `robots.txt read: ${rules.disallow.length} blocked path${rules.disallow.length === 1 ? "" : "s"} for all crawlers. Blocked pages are not crawled.`;
  }
  const homeBlocked = !robotsAllows(rules, homeUrl);
  // AI search readiness: search and user crawlers blocked from the homepage, and llms.txt.
  const { AI_AGENTS, agentAllowed, robotsGroups } = await import("../ai-access");
  const aiGroups =
    robots.ok && robots.status >= 200 && robots.status < 300 ? robotsGroups(robots.body) : [];
  const homePath = new URL(homeUrl).pathname || "/";
  const aiBlocked = AI_AGENTS.filter(
    (a) => a.kind !== "training" && !agentAllowed(aiGroups, a.token, homePath),
  ).map((a) => a.token);
  const llms = await deps.fetchOnce(`${origin}/llms.txt`);
  const llmsTxt = llms.ok
    ? llms.status >= 200 &&
      llms.status < 300 &&
      !/^\s*</.test(llms.body) &&
      !/html/i.test(llms.contentType)
    : null;

  const { readSitemaps } = await import("./gaps.server");
  const sitemap = await readSitemaps(host, deps.fetchPage).catch(() => ({
    pages: [] as string[],
    note: "",
  }));
  const inSitemap = new Set(
    sitemap.pages.filter((p) => sameSite(p, host)).map((p) => p.split("#")[0]!),
  );
  // Pages not worth a visit: those the site's users marked as not for search,
  // utility pages (cart, checkout, account, feeds) and, when the sitemap already
  // lists the posts, numbered archive pages. They are left out of the report anyway.
  const skips = await skipPatterns(Number(site.id));
  const worthVisiting = (url: string) => {
    if (url === homeUrl) return true;
    if (skips.some((p) => matchesSkip(p, url))) return false;
    const reason = builtInSkip(url);
    if (reason === "utility") return false;
    if (reason === "pagination" && inSitemap.size > 0) return false;
    return true;
  };
  // Addresses kept in memory: plenty to choose from, never the whole web of links.
  const maxKnown = limit * 3;
  const budgetMs = crawlTimeBudgetMs(limit);

  const pages = new Map<string, CrawledPage>();
  const outlinks = new Map<string, string[]>();
  const queue: string[] = [];
  const record = (url: string, depth: number): CrawledPage | null => {
    let p = pages.get(url);
    if (!p) {
      if (pages.size >= maxKnown || !worthVisiting(url)) return null;
      p = { url, status: -1, depth, inSitemap: inSitemap.has(url), linkedFrom: [], inlinks: 0 };
      pages.set(url, p);
      queue.push(url);
    } else if (depth < p.depth) p.depth = depth;
    return p;
  };
  record(homeUrl, 0);
  for (const u of inSitemap) if (crawlable(u)) record(u, 99);

  const paceLimits = { maxWorkers: CONCURRENCY, baseDelayMs: DELAY_MS, robotsDelayMs: robotsDelay };
  let pace = startPace(CONCURRENCY, DELAY_MS, robotsDelay);
  let fetched = 0;
  let inFlight = 0;
  let stoppedEarly = false;
  let stopReason: "pages" | "time" = "pages";
  const retried = new Set<string>();
  const worker = async (index: number) => {
    while (queue.length || inFlight > 0) {
      if (queue.length && (fetched >= limit || Date.now() - started > budgetMs)) {
        if (fetched < limit) stopReason = "time";
        stoppedEarly = true;
        return;
      }
      if (!queue.length || index >= pace.workers) {
        // Another worker may still add links from the page it is reading, or the
        // site needs a gentler pace and this worker waits its turn.
        await sleep(index >= pace.workers ? 500 : 50);
        continue;
      }
      const url = queue.shift()!;
      const page = pages.get(url)!;
      if (!robotsAllows(rules, url) && url !== homeUrl) {
        pages.delete(url);
        continue;
      }
      fetched += 1;
      inFlight += 1;
      try {
        await visit(url, page);
      } finally {
        inFlight -= 1;
      }
      if (fetched % 10 === 0) {
        await exec(
          "UPDATE site_crawls SET pages_done = ?, heartbeat_at = UTC_TIMESTAMP() WHERE id = ?",
          [fetched, crawlId],
        );
      }
      await sleep(pace.delayMs);
    }
  };
  const visit = async (url: string, page: CrawledPage) => {
    const t0 = Date.now();
    const res = await deps.fetchOnce(url);
    pace = nextPace(pace, Date.now() - t0, res.ok ? res.status : 0, paceLimits);
    // Too many requests, or briefly unavailable: try that page once more later.
    if (res.ok && (res.status === 429 || res.status === 503) && !retried.has(url)) {
      retried.add(url);
      fetched -= 1;
      queue.push(url);
      return;
    }
    if (!res.ok) {
      page.status = 0;
      page.error = res.error;
    } else {
      page.status = res.status;
      if (res.status >= 300 && res.status < 400 && res.location) {
        page.redirectTo = res.location.split("#")[0]!;
        if (sameSite(page.redirectTo, host) && crawlable(page.redirectTo))
          record(page.redirectTo, page.depth);
      } else if (res.status >= 200 && res.status < 300 && /html/i.test(res.contentType)) {
        const parsed = parsePage(res.body, url);
        page.html = true;
        page.title = parsed.title;
        page.meta = parsed.meta;
        page.noindex = parsed.noindex;
        if (parsed.skip) page.skip = parsed.skip;
        if (parsed.canonical) page.canonical = parsed.canonical;
        page.schemaTypes = parsed.schema.types;
        page.schemaInvalid = parsed.schema.invalid;
        if (parsed.schema.missing.length) page.schemaMissing = parsed.schema.missing;
        outlinks.set(
          url,
          [...new Set(parsed.links.filter((l) => sameSite(l, host)))].slice(0, MAX_OUTLINKS),
        );
        for (const link of parsed.links) {
          if (!sameSite(link, host) || !crawlable(link) || link === url) continue;
          // Query string addresses are only checked when the sitemap lists them.
          if (new URL(link).search && !inSitemap.has(link)) continue;
          const target = record(link, page.depth + 1);
          if (!target) continue;
          target.inlinks += 1;
          if (target.linkedFrom.length < MAX_LINKED_FROM && !target.linkedFrom.includes(url))
            target.linkedFrom.push(url);
        }
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, (_, i) => worker(i)));
  const crawled = [...pages.values()].filter((p) => p.status !== -1);
  const limitReached = stoppedEarly && queue.length > 0;

  await exec("UPDATE site_crawls SET pages_done = ?, heartbeat_at = UTC_TIMESTAMP() WHERE id = ?", [
    crawled.length,
    crawlId,
  ]);
  await saveInventory(Number(site.id), crawled, outlinks);

  const speed = await speedFor(userId, Number(site.id), homeUrl, crawled, deps);
  const { latestCannibalisation } = await import("./cannibal.server");
  const cannibal = await latestCannibalisation(userId, Number(site.id)).catch(() => null);

  const result = analyseCrawl({
    pages: crawled,
    homeUrl,
    homeBlocked,
    limitReached,
    stopReason,
    slowed: pace.slowed,
    robotsNote,
    sitemapPages: inSitemap.size,
    speed: speed.results,
    speedCheckedAt: speed.checkedAt,
    speedNote: speed.note,
    cannibalisation: cannibal ? { count: cannibal.competing, checkedAt: cannibal.createdAt } : null,
    ai: { blocked: aiBlocked, llmsTxt },
  });
  const { applySkips } = await import("../site-audit");
  const skipped = applySkips(result, await skipPatterns(Number(site.id)));
  await exec(
    "UPDATE site_crawls SET status = 'done', result = ?, finished_at = UTC_TIMESTAMP() WHERE id = ?",
    [JSON.stringify(skipped), crawlId],
  );
  const { emailUser, appUrl } = await import("./mail.server");
  const c = skipped.summary.counts;
  await emailUser(userId, "crawl_done", String(crawlId), () => ({
    subject: `Your site audit of ${host} is ready`,
    heading: "Your SEO Audit Action Memo is ready",
    paragraphs: [
      `We crawled ${result.summary.pagesCrawled} page${result.summary.pagesCrawled === 1 ? "" : "s"} on ${host}.`,
      c.Critical + c.High + c.Medium === 0
        ? "No issues found. Nice work."
        : `Found ${c.Critical} critical, ${c.High} high and ${c.Medium} medium issue${c.Medium === 1 ? "" : "s"}, with a four week plan to fix them, critical first.`,
    ],
    button: { label: "Open the memo", url: appUrl("/app#audit") },
  }));
}

// ---------- page inventory, for cluster suggestions ----------

/**
 * Keeps the live, indexable pages from the latest crawl with their titles and
 * the links between them (as positions in the list, to keep it small).
 */
async function saveInventory(
  siteId: number,
  crawled: CrawledPage[],
  outlinks: Map<string, string[]>,
): Promise<void> {
  const live = crawled.filter((p) => p.html && p.status >= 200 && p.status < 300 && !p.noindex);
  const index = new Map(live.map((p, i) => [p.url, i]));
  const redirectTo = new Map(
    crawled.filter((p) => p.redirectTo).map((p) => [p.url, p.redirectTo!]),
  );
  const resolve = (u: string) => index.get(u) ?? index.get(redirectTo.get(u) ?? "");
  const data = live.map((p) => ({
    u: p.url,
    t: (p.title ?? "").slice(0, 200),
    l: [
      ...new Set(
        (outlinks.get(p.url) ?? [])
          .map(resolve)
          .filter((i): i is number => i !== undefined && live[i]!.url !== p.url),
      ),
    ],
  }));
  // Internal links pointing to each page, against the previous crawl.
  const previous = await first<{ data: string }>("SELECT data FROM site_pages WHERE site_id = ?", [
    siteId,
  ]);
  await exec(
    `INSERT INTO site_pages (site_id, data, crawled_at) VALUES (?, ?, UTC_TIMESTAMP())
      ON DUPLICATE KEY UPDATE data = VALUES(data), crawled_at = VALUES(crawled_at)`,
    [siteId, JSON.stringify(data)],
  );
  if (previous) {
    const { recordInboundChanges } = await import("./page-watch.server");
    await recordInboundChanges(siteId, JSON.parse(previous.data), data).catch((error) =>
      console.error("Recording internal link changes failed:", error),
    );
  }
}

// ---------- page speed (Chrome UX Report first, PageSpeed Insights second) ----------

const secs = (ms: unknown) =>
  typeof ms === "number" && Number.isFinite(ms) ? Math.round(ms / 100) / 10 : null;
const num = (v: unknown) => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

async function fieldData(url: string, key: string, f: typeof fetch): Promise<SpeedResult | null> {
  const res = await f(
    `https://chromeuxreport.googleapis.com/v1/records:queryRecord?key=${encodeURIComponent(key)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url, formFactor: "PHONE" }),
      signal: AbortSignal.timeout(20_000),
    },
  );
  if (!res.ok) return null;
  const data = (await res.json()) as {
    record?: { metrics?: Record<string, { percentiles?: { p75?: number | string } }> };
  };
  const m = data.record?.metrics ?? {};
  const p75 = (k: string) => num(m[k]?.percentiles?.p75);
  const lcp = p75("largest_contentful_paint");
  if (lcp === null) return null;
  return {
    url,
    source: "field",
    lcp: secs(lcp),
    fcp: secs(p75("first_contentful_paint")),
    cls: p75("cumulative_layout_shift"),
    inp: p75("interaction_to_next_paint"),
  };
}

async function labData(url: string, key: string, f: typeof fetch): Promise<SpeedResult | null> {
  const params = new URLSearchParams({ url, strategy: "mobile", category: "performance", key });
  const res = await f(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params}`, {
    signal: AbortSignal.timeout(150_000),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    lighthouseResult?: { audits?: Record<string, { numericValue?: number }> };
  };
  const a = data.lighthouseResult?.audits ?? {};
  return {
    url,
    source: "lab",
    lcp: secs(a["largest-contentful-paint"]?.numericValue),
    fcp: secs(a["first-contentful-paint"]?.numericValue),
    cls: num(a["cumulative-layout-shift"]?.numericValue),
  };
}

/** Homepage plus the top pages by clicks (or by internal links without Search Console). */
async function samplePages(
  userId: number,
  siteId: number,
  homeUrl: string,
  crawled: CrawledPage[],
  f: typeof fetch,
): Promise<string[]> {
  const live = crawled.filter((p) => p.html && p.status >= 200 && p.status < 300 && !p.noindex);
  const liveSet = new Set(live.map((p) => p.url));
  const picks = [homeUrl];
  try {
    const sc = await import("./search-console.server");
    const site = await sc.liveSite(userId, siteId);
    if (site?.gsc_property) {
      const data = await sc.gsc(
        userId,
        `/sites/${encodeURIComponent(site.gsc_property)}/searchAnalytics/query`,
        {
          startDate: sc.day(sc.LAG_DAYS + 27),
          endDate: sc.day(sc.LAG_DAYS),
          dimensions: ["page"],
          type: "web",
          rowLimit: 50,
        },
        f,
      );
      for (const r of (data["rows"] ?? []) as Array<{ keys?: string[] }>) {
        const u = r.keys?.[0];
        if (u && liveSet.has(u) && !picks.includes(u)) picks.push(u);
        if (picks.length >= SPEED_PAGES) break;
      }
    }
  } catch {
    /* fall back to internal links */
  }
  for (const p of [...live].sort((a, b) => b.inlinks - a.inlinks)) {
    if (picks.length >= SPEED_PAGES) break;
    if (!picks.includes(p.url)) picks.push(p.url);
  }
  return picks;
}

/**
 * Checks pages for speed: real visitor data first (no daily quota), then a
 * PageSpeed lab test, which uses one call from the service wide daily
 * allowance. Pages that need a lab test after the allowance runs out wait.
 */
async function checkPages(
  urls: string[],
  key: string,
  f: typeof fetch,
): Promise<{ results: SpeedResult[]; waiting: string[] }> {
  const { takeCall } = await import("./api-quota.server");
  const results: SpeedResult[] = [];
  const waiting: string[] = [];
  for (const url of urls) {
    try {
      const field = await fieldData(url, key, f).catch(() => null);
      if (field) {
        results.push(field);
        continue;
      }
      if (!(await takeCall("pagespeed"))) {
        waiting.push(url);
        continue;
      }
      // Lab tests can take two minutes and sometimes fail once, so they get a second try.
      let lab = await labData(url, key, f).catch(() => null);
      if (!lab && (await takeCall("pagespeed"))) lab = await labData(url, key, f);
      if (lab) results.push(lab);
    } catch (error) {
      console.error(`Page speed check failed for ${url}:`, error);
    }
  }
  return { results, waiting };
}

function speedNote(results: SpeedResult[], waiting: number): string {
  const field = results.filter((r) => r.source === "field").length;
  const checked = `${results.length} page${results.length === 1 ? "" : "s"} checked on mobile: ${field} with real visitor data (last 28 days), ${results.length - field} with a lab test.`;
  return waiting
    ? `${checked} ${waiting} more page${waiting === 1 ? "" : "s"} will be checked tomorrow, when the daily page speed allowance resets.`
    : `${checked} Rechecked every 28 days, because real visitor data is a 28 day average.`;
}

async function saveSpeed(siteId: number, results: SpeedResult[], waiting: string[]) {
  const note = speedNote(results, waiting.length);
  await exec(
    `INSERT INTO site_speed (site_id, data, note, checked_at, pending_urls) VALUES (?, ?, ?, UTC_TIMESTAMP(), ?)
      ON DUPLICATE KEY UPDATE data = VALUES(data), note = VALUES(note), checked_at = VALUES(checked_at),
        pending_urls = VALUES(pending_urls)`,
    [
      siteId,
      JSON.stringify(results),
      note.slice(0, 300),
      waiting.length ? JSON.stringify(waiting) : null,
    ],
  );
  return note;
}

async function speedFor(
  userId: number,
  siteId: number,
  homeUrl: string,
  crawled: CrawledPage[],
  deps: Deps,
): Promise<{ results: SpeedResult[]; checkedAt: string | null; note: string }> {
  const cached = await first<{
    data: string;
    note: string;
    checked_at: Date | string;
    pending_urls: string | null;
  }>("SELECT data, note, checked_at, pending_urls FROM site_speed WHERE site_id = ?", [siteId]);
  if (
    cached &&
    !cached.pending_urls &&
    Date.now() - new Date(cached.checked_at).getTime() < SPEED_DAYS * 86_400_000
  ) {
    return {
      results: JSON.parse(cached.data) as SpeedResult[],
      checkedAt: new Date(cached.checked_at).toISOString(),
      note: cached.note,
    };
  }
  const key = process.env["GOOGLE_API_KEY"]?.trim();
  if (!key) return { results: [], checkedAt: null, note: "Page speed checks are not set up yet." };
  const sample = await samplePages(userId, siteId, homeUrl, crawled, deps.fetch);
  const { results, waiting } = await checkPages(sample, key, deps.fetch);
  const note = await saveSpeed(siteId, results, waiting);
  return { results, checkedAt: new Date().toISOString(), note };
}

/**
 * Runs speed checks that waited for a new day's allowance, then puts the
 * results into the site's latest audit. Run by the scheduler every hour.
 */
export async function finishWaitingSpeed(deps: Deps = defaultDeps, limit = 25): Promise<number> {
  const key = process.env["GOOGLE_API_KEY"]?.trim();
  if (!key) return 0;
  const quota = await import("./api-quota.server");
  if ((await quota.usedToday("pagespeed")) >= quota.dailyCap("pagespeed")) return 0;
  const waiting = await rows<{ site_id: number; data: string; pending_urls: string }>(
    "SELECT site_id, data, pending_urls FROM site_speed WHERE pending_urls IS NOT NULL ORDER BY checked_at LIMIT ?",
    [limit],
  );
  let finished = 0;
  for (const row of waiting) {
    const siteId = Number(row.site_id);
    const before = JSON.parse(row.data) as SpeedResult[];
    const urls = (JSON.parse(row.pending_urls) as string[]).filter(
      (u) => !before.some((r) => r.url === u),
    );
    const { results, waiting: still } = await checkPages(urls, key, deps.fetch);
    if (urls.length && still.length === urls.length) break; // today's allowance is used up
    const all = [...before, ...results];
    const note = await saveSpeed(siteId, all, still);
    const crawl = await first<{ id: number; result: string }>(
      "SELECT id, result FROM site_crawls WHERE site_id = ? AND status = 'done' AND result IS NOT NULL ORDER BY id DESC LIMIT 1",
      [siteId],
    );
    if (crawl) {
      const updated = withSpeed(
        JSON.parse(crawl.result) as AuditResult,
        all,
        new Date().toISOString(),
        note,
      );
      await exec("UPDATE site_crawls SET result = ? WHERE id = ?", [
        JSON.stringify(updated),
        crawl.id,
      ]);
    }
    if (!still.length) finished += 1;
  }
  return finished;
}

// ---------- reading results ----------

type CrawlRow = {
  id: number;
  status: string;
  pages_done: number;
  page_limit: number;
  error: string | null;
  result: string | null;
  created_at: Date | string;
  finished_at: Date | string | null;
};

function summary(r: CrawlRow): CrawlSummary {
  return {
    id: Number(r.id),
    status: r.status as CrawlStatus,
    pagesDone: Number(r.pages_done),
    pageLimit: Number(r.page_limit),
    error: r.error,
    createdAt: new Date(r.created_at).toISOString(),
    finishedAt: r.finished_at ? new Date(r.finished_at).toISOString() : null,
  };
}

export type AuditState = {
  available: boolean;
  siteUrl: string | null;
  used: number;
  limit: number;
  pageLimit: number;
  current: CrawlSummary | null;
  latest: StoredAudit | null;
  history: Array<CrawlSummary & { counts: AuditResult["summary"]["counts"] | null }>;
  /** Google's own index status for the site's important pages (weekly, with Search Console). */
  indexing?: import("./url-inspection.server").IndexingState | null;
  /** Clicks a month for each page in the latest audit's issues, from the saved weekly history. */
  earnings?: Record<string, number>;
};

export async function auditState(user: User): Promise<AuditState> {
  const limits = planFor(user.plan).limits;
  const base = {
    available: auditAvailable(user.plan),
    used: 0,
    limit: limits.crawlsPerMonth,
    pageLimit: limits.crawlPagesPerCrawl,
    current: null,
    latest: null,
    history: [],
  };
  const id = await activeSiteId(user.id);
  const site = id
    ? await first<{ id: number; url: string }>("SELECT id, url FROM sites WHERE id = ?", [id])
    : null;
  if (!site || !base.available) return { ...base, siteUrl: site?.url ?? null };
  const list = await rows<CrawlRow>(
    `SELECT id, status, pages_done, page_limit, error, created_at, finished_at,
            CASE WHEN id = (SELECT MAX(id) FROM site_crawls WHERE site_id = ? AND status = 'done') THEN result ELSE NULL END AS result
       FROM site_crawls WHERE site_id = ? ORDER BY id DESC LIMIT 24`,
    [site.id, site.id],
  );
  const current = list.find((r) => r.status === "queued" || r.status === "running");
  const latestRow = list.find((r) => r.status === "done" && r.result);
  let latest: StoredAudit | null = null;
  if (latestRow?.result) {
    try {
      latest = {
        ...summary(latestRow),
        siteUrl: site.url,
        result: JSON.parse(latestRow.result) as AuditResult,
      };
    } catch {
      latest = null;
    }
  }
  // Broken pages other sites link to are worth fixing first: say how many link to each.
  if (latest) {
    const { brokenWithLinks } = await import("./backlinks.server");
    const { pageKey } = await import("./page-data.server");
    const linked = new Map(
      (await brokenWithLinks(Number(site.id)).catch(() => [])).map((b) => [
        pageKey(b.page),
        b.referringDomains,
      ]),
    );
    if (linked.size)
      for (const g of latest.result.groups)
        if (g.type === "broken_page")
          for (const i of g.issues) {
            const n = linked.get(pageKey(i.url));
            if (n)
              i.detail = `${i.detail} ${n} other site${n === 1 ? " links" : "s link"} here, so redirect it first (see Backlinks).`;
          }
  }
  const history = await rows<{ id: number; result_counts: string | null } & CrawlRow>(
    `SELECT id, status, pages_done, page_limit, error, created_at, finished_at, NULL AS result,
            JSON_EXTRACT(result, '$.summary.counts') AS result_counts
       FROM site_crawls WHERE site_id = ? AND status = 'done' ORDER BY id DESC LIMIT 12`,
    [site.id],
  );
  const { indexingFor } = await import("./url-inspection.server");
  // What each page with a problem earns, so the fixes that cost money come first.
  const earnings: Record<string, number> = {};
  if (latest) {
    const { pageClicksMonthly, pageKey } = await import("./page-data.server");
    const clicks = await pageClicksMonthly(Number(site.id)).catch(() => new Map<string, number>());
    for (const g of latest.result.groups)
      for (const i of g.issues) {
        const c = clicks.get(pageKey(i.url));
        if (c) earnings[i.url] = c;
      }
  }
  return {
    ...base,
    earnings,
    siteUrl: site.url,
    indexing: await indexingFor(Number(site.id)).catch(() => null),
    used: await crawlsThisMonth(user.id, site.url),
    current: current ? summary(current) : null,
    latest,
    history: history.map((h) => {
      let counts = null;
      try {
        counts = h.result_counts
          ? typeof h.result_counts === "string"
            ? JSON.parse(h.result_counts)
            : h.result_counts
          : null;
      } catch {
        counts = null;
      }
      return { ...summary(h), counts };
    }),
  };
}

/** Progress of the site's running crawl, for polling. */
export async function crawlProgress(user: User): Promise<CrawlSummary | null> {
  const site = await siteFor(user);
  const row = await first<CrawlRow>(
    "SELECT id, status, pages_done, page_limit, error, NULL AS result, created_at, finished_at FROM site_crawls WHERE site_id = ? ORDER BY id DESC LIMIT 1",
    [site.id],
  );
  return row ? summary(row) : null;
}
