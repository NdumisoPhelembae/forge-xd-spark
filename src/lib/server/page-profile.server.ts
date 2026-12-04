// The page profile: everything the tool knows about one page of the active
// site, in one place. Searches it ranks for (Search Console, last 28 days),
// clicks and position by week (saved history), changes and CTR tests, audit
// problems, indexing, clusters, the latest GEO page check, visits and AI
// visits (Google Analytics), how it fared in each Google update, and actions.
// Cannibalisation is left out on purpose. Server only.
import { backlinksPro } from "../backlinks";
import { first, rows } from "./db.server";
import { planFor, type PlanId } from "../plans";
import { activeSiteId } from "./sites.server";
import { pageKey, pathKey, weeklyFor, type Totals } from "./page-data.server";

export class PageProfileError extends Error {}

export type PageProfile = {
  url: string;
  path: string;
  clicksMonthly: number | null;
  weekly: Array<Totals & { week: string }>;
  searches: Array<{ query: string; clicks: number; impressions: number; position: number }> | null;
  changes: Array<{ on: string; field: string; value: string }>;
  ctrTests: Array<{ keyword: string; startedOn: string; status: string }>;
  audit: Array<{ title: string; severity: string; detail: string }>;
  auditOn: string | null;
  indexing: { verdict: string; coverage: string; checkedOn: string } | null;
  clusters: Array<{ name: string; role: "destination" | "post" }>;
  geo: { score: number; checkedOn: string } | null;
  analytics: {
    visits: number;
    prevVisits: number;
    engaged: number;
    keyEvents: number;
    aiVisits: number;
    aiPrevVisits: number;
    aiFrom: string[];
  } | null;
  updates: Array<{
    title: string;
    begin: string;
    result: "gained" | "lost";
    before: number;
    after: number;
  }>;
  actions: Array<{ title: string; doneOn: string; result: string }>;
  /** Other sites linking to the page (Pro and above, once Backlinks has run). */
  linkedFrom: number | null;
};

const iso = (v: Date | string) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);

export async function pageProfile(
  user: { id: number; plan: PlanId },
  url: string,
  f: typeof fetch = fetch,
): Promise<PageProfile> {
  const id = await activeSiteId(user.id);
  const site = id
    ? await first<{ id: number; url: string; gsc_property: string | null }>(
        "SELECT id, url, gsc_property FROM sites WHERE id = ? AND user_id = ?",
        [id, user.id],
      )
    : null;
  if (!site) throw new PageProfileError("Add a site first.");
  const base = (site.url.includes("://") ? site.url : `https://${site.url}`).replace(/\/+$/, "");
  let target: URL;
  try {
    target = new URL(url.startsWith("/") ? `${base}${url}` : url);
  } catch {
    throw new PageProfileError("That is not a page address.");
  }
  const host = (h: string) => h.replace(/^www\./, "").toLowerCase();
  if (
    host(target.hostname) !==
    host(new URL(site.url.includes("://") ? site.url : `https://${site.url}`).hostname)
  )
    throw new PageProfileError("That page is not on the active site.");
  const full = target.href;
  const key = pageKey(full);
  const path = pathKey(full);
  const siteId = Number(site.id);
  // Address variants: with and without the trailing slash and www.
  const variants = [...new Set([full, full.replace(/\/$/, ""), `${full.replace(/\/$/, "")}/`])];
  const marks = variants.map(() => "?").join(",");

  const weekly = await weeklyFor(siteId, "page", full).catch(() => []);
  const last4 = weekly.slice(-4);
  const clicksMonthly = last4.length
    ? Math.round((last4.reduce((s, w) => s + w.clicks, 0) * 30.4) / (last4.length * 7))
    : null;

  // Searches for this page over the last 28 settled days, when Search Console is connected.
  let searches: PageProfile["searches"] = null;
  if (site.gsc_property) {
    try {
      const { gsc, day, LAG_DAYS } = await import("./search-console.server");
      const r = await gsc(
        user.id,
        `/sites/${encodeURIComponent(site.gsc_property)}/searchAnalytics/query`,
        {
          startDate: day(LAG_DAYS + 27),
          endDate: day(LAG_DAYS),
          type: "web",
          dimensions: ["query"],
          rowLimit: 25,
          dimensionFilterGroups: [
            {
              groupType: "or",
              filters: variants.map((v) => ({
                dimension: "page",
                operator: "equals",
                expression: v,
              })),
            },
          ],
        },
        f,
      );
      searches = (
        (r["rows"] ?? []) as Array<{
          keys?: string[];
          clicks?: number;
          impressions?: number;
          position?: number;
        }>
      )
        .filter((x) => x.keys?.[0])
        .map((x) => ({
          query: String(x.keys![0]),
          clicks: Math.round(x.clicks ?? 0),
          impressions: Math.round(x.impressions ?? 0),
          position: Number(x.position ?? 0),
        }))
        .slice(0, 20);
    } catch {
      searches = null;
    }
  }

  const changes = (
    await rows<{ detected_on: Date | string; field: string; new_value: string }>(
      `SELECT detected_on, field, new_value FROM page_changes WHERE site_id = ? AND url IN (${marks})
        ORDER BY detected_on DESC LIMIT 20`,
      [siteId, ...variants],
    )
  ).map((c) => ({ on: iso(c.detected_on), field: c.field, value: c.new_value.slice(0, 200) }));

  const ctrTests = (
    await rows<{ keyword: string; started_on: Date | string; status: string }>(
      `SELECT keyword, started_on, status FROM ctr_tests WHERE site_id = ? AND page_url IN (${marks})
        AND status <> 'replaced' ORDER BY started_on DESC LIMIT 20`,
      [siteId, ...variants],
    )
  ).map((t) => ({ keyword: t.keyword, startedOn: iso(t.started_on), status: t.status }));

  let audit: PageProfile["audit"] = [];
  let auditOn: string | null = null;
  const crawl = await first<{ result: string; finished_at: Date | string }>(
    "SELECT result, finished_at FROM site_crawls WHERE site_id = ? AND status = 'done' AND result IS NOT NULL ORDER BY id DESC LIMIT 1",
    [siteId],
  );
  if (crawl) {
    try {
      const r = JSON.parse(crawl.result) as import("../site-audit").AuditResult;
      auditOn = iso(crawl.finished_at);
      audit = r.groups.flatMap((g) =>
        g.issues
          .filter((i) => pageKey(i.url) === key)
          .map((i) => ({ title: g.title, severity: i.severity, detail: i.detail })),
      );
    } catch {
      audit = [];
    }
  }

  const ins = await first<{ verdict: string; coverage: string; checked_at: Date | string }>(
    `SELECT verdict, coverage, checked_at FROM url_inspections WHERE site_id = ? AND url IN (${marks})
      ORDER BY checked_at DESC LIMIT 1`,
    [siteId, ...variants],
  );

  const clusters = [
    ...(
      await rows<{ name: string }>(
        `SELECT name FROM clusters WHERE site_id = ? AND destination IN (${marks})`,
        [siteId, ...variants],
      )
    ).map((c) => ({ name: c.name, role: "destination" as const })),
    ...(
      await rows<{ name: string }>(
        `SELECT c.name FROM cluster_posts p JOIN clusters c ON c.id = p.cluster_id
          WHERE c.site_id = ? AND p.url IN (${marks})`,
        [siteId, ...variants],
      )
    ).map((c) => ({ name: c.name, role: "post" as const })),
  ];

  let geo: PageProfile["geo"] = null;
  const g = await first<{ result: string | null; created_at: Date | string }>(
    `SELECT result, created_at FROM geo_checks WHERE user_id = ? AND url IN (${marks}) AND result IS NOT NULL
      ORDER BY id DESC LIMIT 1`,
    [user.id, ...variants],
  );
  if (g?.result) {
    try {
      const r = JSON.parse(g.result) as { score?: number };
      if (typeof r.score === "number") geo = { score: r.score, checkedOn: iso(g.created_at) };
    } catch {
      geo = null;
    }
  }

  let analytics: PageProfile["analytics"] = null;
  const { latestReportFor } = await import("./analytics.server");
  const report = await latestReportFor(siteId).catch(() => null);
  if (report) {
    const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
    const o = report.organic.pages.find((p) => norm(p.page) === path);
    const ai = report.ai.pages.find((p) => norm(p.page) === path);
    if (o || ai)
      analytics = {
        visits: o?.sessions ?? 0,
        prevVisits: o?.prevSessions ?? 0,
        engaged: o?.engaged ?? 0,
        keyEvents: o?.keyEvents ?? 0,
        aiVisits: ai?.sessions ?? 0,
        aiPrevVisits: ai?.prevSessions ?? 0,
        aiFrom: ai?.assistants ?? [],
      };
  }

  const updates: PageProfile["updates"] = [];
  const { impactsFor, recentUpdates } = await import("./google-updates.server");
  const impacts = await impactsFor(siteId).catch(() => ({}));
  for (const u of await recentUpdates().catch(() => [])) {
    const i = (impacts as Record<string, { impact: import("../google-updates").UpdateImpact }>)[
      u.id
    ]?.impact;
    if (!i) continue;
    const mover = [...i.pagesUp, ...i.pagesDown].find((m) => pageKey(m.key) === key);
    const won = i.wonList?.some((p) => pageKey(p) === key);
    const lost = i.lostList?.some((p) => pageKey(p) === key);
    if (mover || won || lost)
      updates.push({
        title: u.title,
        begin: u.begin,
        result: mover
          ? mover.clicksAfter >= mover.clicksBefore
            ? "gained"
            : "lost"
          : won
            ? "gained"
            : "lost",
        before: mover?.clicksBefore ?? 0,
        after: mover?.clicksAfter ?? 0,
      });
  }

  const actions = (
    await rows<{ title: string; done_on: Date | string; result: string | null }>(
      `SELECT title, done_on, result FROM actions_done WHERE site_id = ? AND page IN (${marks}) ORDER BY done_on DESC LIMIT 20`,
      [siteId, ...variants],
    )
  ).map((a) => {
    let result = "Checked 28 days after it was marked done.";
    try {
      if (a.result) result = (JSON.parse(a.result) as { sentence: string }).sentence;
    } catch {
      // Keep the default.
    }
    return { title: a.title, doneOn: iso(a.done_on), result };
  });

  return {
    url: full,
    path,
    clicksMonthly,
    weekly,
    searches,
    changes,
    ctrTests,
    audit,
    auditOn,
    indexing: ins
      ? { verdict: ins.verdict, coverage: ins.coverage, checkedOn: iso(ins.checked_at) }
      : null,
    clusters,
    geo,
    analytics,
    updates,
    actions,
    linkedFrom: backlinksPro(planFor(user.plan).id)
      ? await (
          await import("./backlinks.server")
        )
          .linksToPage(Number(site.id), full)
          .catch(() => null)
      : null,
  };
}
