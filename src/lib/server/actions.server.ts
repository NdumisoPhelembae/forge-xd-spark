// This week: one list of what to do on the active site, gathered from the
// Visibility Gap, CTR tests, Opportunities, Google updates, the indexing check
// and the site audit, ranked by clicks a month at stake. Marking one done logs
// it (Progress timeline) and checks it 28 days later against the saved weekly
// Search Console history. Server only. Logic: src/lib/actions.ts.
import { exec, first, rows } from "./db.server";
import { planFor, type PlanId } from "../plans";
import {
  CHECK_DAYS,
  judgeDone,
  rankActions,
  type Action,
  type ActionKind,
  type DoneAction,
  type DoneCheck,
  type Window,
} from "../actions";
import { analyse } from "../visibility-gap";
import { activeSiteId } from "./sites.server";

/** The active site, with or without Search Console (audit actions need no connection). */
async function liveSite(userId: number): Promise<{ id: number; url: string } | null> {
  const id = await activeSiteId(userId);
  return id
    ? first<{ id: number; url: string }>("SELECT id, url FROM sites WHERE id = ? AND user_id = ?", [
        id,
        userId,
      ])
    : null;
}
import { lastWeeks, pageClicksMonthly, pageKey, totalsOver } from "./page-data.server";

export class ActionError extends Error {}

const n = (v: number) => Math.round(v).toLocaleString("en-GB");
const pathOf = (url: string) => {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return url;
  }
};
const iso = (v: Date | string) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);

/** Every candidate action for a site, unranked. */
export async function candidates(
  user: { id: number; plan: PlanId },
  site: { id: number; url: string },
): Promise<Action[]> {
  const out: Action[] = [];
  const limits = planFor(user.plan).limits;
  const clicks = await pageClicksMonthly(site.id).catch(() => new Map<string, number>());
  const { latestTrends } = await import("./gsc-trends.server");
  const trends = (await latestTrends(site.id).catch(() => null))?.trends ?? null;

  // Visibility Gap: biggest missed clicks not already in a CTR test.
  const { latestGapReport } = await import("./reports.server");
  const report = await latestGapReport(user.id, site.id).catch(() => null);
  const { listTests } = await import("./ctr.server");
  const tests = limits.ctrOptimization ? await listTests(user.id, site.id).catch(() => []) : [];
  const testing = new Set(
    tests.filter((t) => t.status === "testing").map((t) => t.keyword.toLowerCase()),
  );
  if (report && report.site.id === site.id) {
    const a = analyse(report.rows, report.settings);
    const months = report.settings.months || 1;
    for (const r of a.nonBranded.underperforming.slice(0, 15)) {
      if (testing.has(r.query.toLowerCase())) continue;
      const missed = Math.round(r.missedClicks / months);
      if (missed < 3) continue;
      const page = trends?.landing?.[r.query.toLowerCase()] ?? null;
      out.push({
        key: `rewrite:${r.query.toLowerCase()}`,
        kind: "rewrite",
        title: `Rewrite the title and meta for "${r.query}"`,
        detail: `Position ${r.position.toFixed(1)} with a ${(r.ctr * 100).toFixed(1)}% click rate, against ${(r.expectedCtr * 100).toFixed(0)}% expected.${page ? ` Page: ${pathOf(page)}.` : ""}`,
        value: missed,
        valueLabel: `${n(missed)} missed clicks a month`,
        page,
        keyword: r.query,
        tab: "ctr",
      });
    }
    // CTR tests that need a second try.
    const missedBy = new Map(
      a.nonBranded.scored.map((r) => [r.query.toLowerCase(), Math.round(r.missedClicks / months)]),
    );
    for (const t of tests.filter((x) => x.status === "rewrite")) {
      const missed = missedBy.get(t.keyword.toLowerCase()) ?? 0;
      out.push({
        key: `retry:${t.keyword.toLowerCase()}`,
        kind: "retry",
        title: `Second rewrite for "${t.keyword}"`,
        detail: `The first rewrite did not lift the click rate enough. Try a different angle.`,
        value: Math.max(missed, 5),
        valueLabel: missed ? `${n(missed)} missed clicks a month` : "Test needs a second try",
        page: t.pageUrl,
        keyword: t.keyword,
        tab: "ctr",
      });
    }
  }

  if (trends) {
    // Quick wins with pages ready to link from.
    for (const q of trends.quickWins.slice(0, 15)) {
      if (!q.page || !q.links?.length) continue;
      out.push({
        key: `links:${q.query.toLowerCase()}`,
        kind: "links",
        title: `Add ${q.links.length} internal link${q.links.length === 1 ? "" : "s"} to ${pathOf(q.page)}`,
        detail: `It sits at ${q.position.toFixed(1)} for "${q.query}". Links from your related pages, with the search as the link text, are the fastest push into the top 3.`,
        value: Math.round(q.gain),
        valueLabel: `+${n(q.gain)} clicks a month at position 3`,
        page: q.page,
        keyword: q.query,
        tab: "opportunities",
      });
    }
    // Pages losing clicks.
    for (const p of trends.losingPages.slice(0, 8)) {
      const lost = p.clicksBefore - p.clicksNow;
      out.push({
        key: `losing:${pageKey(p.page)}`,
        kind: "losing",
        title: `Find out why ${pathOf(p.page)} is losing clicks`,
        detail:
          p.positionNow > p.positionBefore + 1
            ? `Position fell from ${p.positionBefore.toFixed(1)} to ${p.positionNow.toFixed(1)}: a competitor overtook it. Refresh and strengthen the page.`
            : `Position held but impressions fell: less demand, or an AI answer above it. Check the results page before changing anything.`,
        value: lost,
        valueLabel: `${n(lost)} clicks lost in 28 days`,
        page: p.page,
        keyword: null,
        tab: "opportunities",
      });
    }
  }

  // Pages that lost in two or more Google updates.
  if (limits.cannibalisation) {
    const { impactsFor, recentUpdates } = await import("./google-updates.server");
    const { updateProfile } = await import("../update-profile");
    const impacts = await impactsFor(site.id).catch(() => ({}) as Record<string, never>);
    const updates = (await recentUpdates().catch(() => [])).map((u) => ({
      ...u,
      impact:
        (impacts as Record<string, { impact: import("../google-updates").UpdateImpact }>)[u.id]
          ?.impact ?? null,
    }));
    const yearAgo = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
    for (const p of updateProfile(updates, [], yearAgo, "").atRisk.slice(0, 8)) {
      const c = clicks.get(pageKey(p.page)) ?? 0;
      out.push({
        key: `at_risk:${pageKey(p.page)}`,
        kind: "at_risk",
        title: `Refresh ${pathOf(p.page)}`,
        detail: `It lost clicks in ${p.times} Google updates (${p.updates.slice(0, 3).join(", ")}). Make it the best answer to its search, with real experience and up to date detail.`,
        value: Math.max(c, 5),
        valueLabel: `${n(c)} clicks a month to protect`,
        page: p.page,
        keyword: null,
        tab: "updates",
      });
    }
  }

  // Indexing: pages Google has not indexed.
  const { indexingFor } = await import("./url-inspection.server");
  const indexing = await indexingFor(site.id).catch(() => null);
  if (indexing && indexing.notIndexed > 0)
    out.push({
      key: `indexing:${site.id}`,
      kind: "indexing",
      title: `Check ${indexing.notIndexed} page${indexing.notIndexed === 1 ? "" : "s"} Google has not indexed`,
      detail:
        "Pages Google has not indexed cannot rank. Some are meant to stay out, like checkout or account pages. For the rest, the indexing check gives the reason and the fix.",
      value: Math.min(200, indexing.notIndexed * 5),
      valueLabel: `${indexing.notIndexed} page${indexing.notIndexed === 1 ? "" : "s"} not in Google`,
      page: null,
      keyword: null,
      tab: "audit",
    });

  // Broken pages other sites link to: a 301 brings that link value back.
  if (planFor(user.plan).id !== "free") {
    const { brokenWithLinks } = await import("./backlinks.server");
    for (const b of (await brokenWithLinks(site.id).catch(() => [])).slice(0, 8)) {
      const to = b.redirectTo ? pathOf(b.redirectTo) : null;
      out.push({
        key: `redirect:${pageKey(b.page)}`,
        kind: "redirect",
        title: to
          ? `Redirect ${pathOf(b.page)} to ${to}`
          : `Redirect ${pathOf(b.page)} to its closest live page`,
        detail: `${b.referringDomains} other site${b.referringDomains === 1 ? " links" : "s link"} to this page, but it answers with an HTTP ${b.status} error, so that link value is lost. A 301 redirect to the page that now covers the topic gets it back.`,
        // Each linking site counts, and a broken page with links is worth fixing early.
        value: 30 + b.referringDomains * 5,
        valueLabel: `${b.referringDomains} site${b.referringDomains === 1 ? "" : "s"} link to it`,
        page: b.redirectTo ?? b.page,
        keyword: null,
        tab: "backlinks",
      });
    }
  }

  // Site audit: Critical and High problems, weighed by what the pages earn.
  if (limits.siteAudit) {
    const latest = await first<{ result: string }>(
      "SELECT result FROM site_crawls WHERE site_id = ? AND status = 'done' AND result IS NOT NULL ORDER BY id DESC LIMIT 1",
      [site.id],
    );
    if (latest) {
      try {
        const result = JSON.parse(latest.result) as import("../site-audit").AuditResult;
        for (const g of result.groups.filter((x) => x.severity !== "Medium" && x.issues.length)) {
          const earned = g.issues.reduce((s, i) => s + (clicks.get(pageKey(i.url)) ?? 0), 0);
          out.push({
            key: `audit:${g.type}`,
            kind: "audit",
            title: `${g.title} (${g.issues.length} page${g.issues.length === 1 ? "" : "s"})`,
            detail: g.steps[0] ?? g.impact,
            // Critical problems come first even on pages that earn little.
            value: earned + (g.severity === "Critical" ? 150 : 40),
            valueLabel: earned
              ? `Pages earning ${n(earned)} clicks a month`
              : `${g.severity} problem`,
            page: null,
            keyword: null,
            tab: "audit",
          });
        }
      } catch {
        // A broken stored result is skipped.
      }
    }
  }
  return out;
}

export type ThisWeek = {
  siteUrl: string | null;
  actions: Action[];
  done: DoneAction[];
};

function parseCheck(raw: string | null): DoneCheck | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as DoneCheck;
  } catch {
    return null;
  }
}

export async function doneFor(siteId: number, limit = 30): Promise<DoneAction[]> {
  const list = await rows<{
    id: number;
    action_key: string;
    kind: string;
    title: string;
    page: string | null;
    keyword: string | null;
    done_on: Date | string;
    check_on: Date | string;
    result: string | null;
  }>(
    "SELECT id, action_key, kind, title, page, keyword, done_on, check_on, result FROM actions_done WHERE site_id = ? ORDER BY done_on DESC, id DESC LIMIT ?",
    [siteId, limit],
  );
  return list.map((r) => ({
    id: Number(r.id),
    key: r.action_key,
    kind: r.kind as ActionKind,
    title: r.title,
    page: r.page,
    keyword: r.keyword,
    doneOn: iso(r.done_on),
    checkOn: iso(r.check_on),
    check: parseCheck(r.result) ?? {
      verdict: "waiting",
      sentence: `Checked on ${iso(r.check_on)}, 28 days after you marked it done.`,
    },
  }));
}

export async function thisWeek(user: { id: number; plan: PlanId }): Promise<ThisWeek> {
  const site = await liveSite(user.id);
  if (!site) return { siteUrl: null, actions: [], done: [] };
  const s = { id: Number(site.id), url: site.url };
  const all = await candidates(user, s);
  const doneKeys = new Set(
    (
      await rows<{ action_key: string }>(
        // Done in the last 90 days stays off the list; older can come back if it still applies.
        "SELECT action_key FROM actions_done WHERE site_id = ? AND done_on >= UTC_DATE() - INTERVAL 90 DAY",
        [s.id],
      )
    ).map((r) => r.action_key),
  );
  return {
    siteUrl: site.url,
    actions: rankActions(all, doneKeys, 10),
    done: await doneFor(s.id, 10),
  };
}

/** What to compare against later: the page's or search's last 4 saved weeks. */
async function windowFor(
  siteId: number,
  page: string | null,
  keyword: string | null,
  weeks: string[],
): Promise<Window | null> {
  if (page) {
    const t = (await totalsOver(siteId, "page", weeks)).get(pageKey(page));
    return t
      ? { clicks: t.clicks, impressions: t.impressions, position: t.position }
      : { clicks: 0, impressions: 0, position: 0 };
  }
  if (keyword) {
    const t = (await totalsOver(siteId, "query", weeks)).get(keyword.toLowerCase());
    return t
      ? { clicks: t.clicks, impressions: t.impressions, position: t.position }
      : { clicks: 0, impressions: 0, position: 0 };
  }
  return null;
}

export async function markDone(
  user: { id: number; plan: PlanId },
  input: Record<string, unknown>,
): Promise<void> {
  const site = await liveSite(user.id);
  if (!site) throw new ActionError("Add a site first.");
  const key = String(input["key"] ?? "").slice(0, 300);
  if (!key) throw new ActionError("That action could not be found. Refresh the page.");
  // Only actions the tool would list right now can be marked done.
  const action = (await candidates(user, { id: Number(site.id), url: site.url })).find(
    (a) => a.key === key,
  );
  if (!action) throw new ActionError("That action is no longer on the list. Refresh the page.");
  const weeks = await lastWeeks(Number(site.id), 4);
  const before = await windowFor(Number(site.id), action.page, action.keyword, weeks);
  const extra =
    action.kind === "indexing"
      ? { notIndexed: Number(/^Get (\d+)/.exec(action.title)?.[1] ?? 0) }
      : action.kind === "audit"
        ? { issues: Number(/\((\d+) page/.exec(action.title)?.[1] ?? 0) }
        : {};
  await exec(
    `INSERT INTO actions_done (site_id, action_key, kind, title, page, keyword, done_on, check_on, before_data)
     VALUES (?, ?, ?, ?, ?, ?, UTC_DATE(), UTC_DATE() + INTERVAL ${CHECK_DAYS} DAY, ?)
     ON DUPLICATE KEY UPDATE kind = VALUES(kind), title = VALUES(title), page = VALUES(page), keyword = VALUES(keyword),
       done_on = VALUES(done_on), check_on = VALUES(check_on), before_data = VALUES(before_data), result = NULL`,
    [
      site.id,
      key,
      action.kind,
      action.title.slice(0, 300),
      action.page,
      action.keyword,
      JSON.stringify({ window: before, ...extra }),
    ],
  );
}

export async function undoDone(user: { id: number }, id: number): Promise<void> {
  const site = await liveSite(user.id);
  if (site) await exec("DELETE FROM actions_done WHERE id = ? AND site_id = ?", [id, site.id]);
}

/** Hourly: check done actions whose 28 days are over and whose 4 weeks after are saved. */
/**
 * A done action whose result cannot be judged yet is looked at again in a week,
 * so rows that keep waiting never take every slot from other accounts.
 */
async function later(id: number) {
  await exec("UPDATE actions_done SET check_on = UTC_DATE() + INTERVAL 7 DAY WHERE id = ?", [id]);
}

export async function checkDueActions(limit = 30): Promise<number> {
  const due = await rows<{
    id: number;
    site_id: number;
    action_key: string;
    kind: string;
    page: string | null;
    keyword: string | null;
    done_on: Date | string;
    before_data: string | null;
  }>(
    "SELECT id, site_id, action_key, kind, page, keyword, done_on, before_data FROM actions_done WHERE result IS NULL AND check_on <= UTC_DATE() ORDER BY check_on LIMIT ?",
    [limit],
  );
  let checked = 0;
  for (const d of due) {
    const siteId = Number(d.site_id);
    const doneOn = iso(d.done_on);
    let before: { window?: Window | null; notIndexed?: number; issues?: number } = {};
    try {
      before = d.before_data ? JSON.parse(d.before_data) : {};
    } catch {
      before = {};
    }
    let check: DoneCheck;
    if (d.kind === "indexing") {
      const run = await first<{ not_indexed: number; finished_at: Date | string }>(
        "SELECT not_indexed, finished_at FROM inspection_runs WHERE site_id = ?",
        [siteId],
      );
      if (!run || iso(run.finished_at) <= doneOn) {
        await later(d.id); // wait for a check after it
        continue;
      }
      const was = before.notIndexed ?? 0;
      const now = Number(run.not_indexed);
      check =
        now < was
          ? { verdict: "better", sentence: `Worked: pages not indexed ${was} → ${now}.` }
          : now > was
            ? { verdict: "worse", sentence: `Not yet: pages not indexed ${was} → ${now}.` }
            : { verdict: "same", sentence: `No change yet: ${now} pages still not indexed.` };
    } else if (d.kind === "audit") {
      const crawl = await first<{ result: string; finished_at: Date | string }>(
        "SELECT result, finished_at FROM site_crawls WHERE site_id = ? AND status = 'done' AND result IS NOT NULL ORDER BY id DESC LIMIT 1",
        [siteId],
      );
      if (!crawl || iso(crawl.finished_at) <= doneOn) {
        await later(d.id); // wait for a crawl after it
        continue;
      }
      const type = d.action_key.replace(/^audit:/, "");
      let now = 0;
      try {
        const r = JSON.parse(crawl.result) as import("../site-audit").AuditResult;
        now = r.groups.find((g) => g.type === type)?.issues.length ?? 0;
      } catch {
        await later(d.id);
        continue;
      }
      const was = before.issues ?? 0;
      check =
        now < was
          ? {
              verdict: "better",
              sentence: `Worked: pages with the problem ${was} → ${now} in the latest crawl.`,
            }
          : {
              verdict: now > was ? "worse" : "same",
              sentence: `Pages with the problem ${was} → ${now} in the latest crawl.`,
            };
    } else {
      // Four saved weeks starting after the done date.
      const after = (
        await rows<{ week: Date | string }>(
          "SELECT DISTINCT week FROM gsc_weekly_rows WHERE site_id = ? AND dim = 'page' AND week > ? ORDER BY week LIMIT 4",
          [siteId, doneOn],
        )
      ).map((r) => iso(r.week));
      if (after.length < 4) {
        await later(d.id);
        continue;
      }
      const now = await windowFor(siteId, d.page, d.keyword, after);
      check = judgeDone(before.window ?? null, now, true);
    }
    await exec("UPDATE actions_done SET result = ? WHERE id = ?", [JSON.stringify(check), d.id]);
    checked += 1;
  }
  return checked;
}
