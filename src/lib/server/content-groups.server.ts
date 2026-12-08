// Content groups and topic clusters (8 December 2026): the latest four weeks of
// pages and searches against the four before, from the weekly Search Console
// archive, grouped by section and topic, with Google Analytics visits and key
// events per page when Analytics is connected. Owners can add their own groups
// by address pattern. Read only apart from the owner's groups. Server only.
import { exec, first, rows } from "./db.server";
import { activeSiteId } from "./sites.server";
import {
  byClicks,
  decayMatrix,
  groupPages,
  lastMonths,
  groupQueries,
  isFile,
  pathOf,
  validPattern,
  type DecayMatrix,
  type Group,
  type GroupRule,
  type ItemStat,
} from "../content-groups";

export class GroupsError extends Error {}

type User = { id: number };

export type ContentGroupsState = {
  siteUrl: string | null;
  /** The two four week windows compared, or null before there are eight weeks. */
  windows: { now: [string, string]; prev: [string, string] | null } | null;
  pages: Group[];
  searches: Group[];
  /** Files such as PDFs that earn clicks, which Analytics cannot track. */
  files: { count: number; clicks: number; top: Array<{ url: string; clicks: number }> } | null;
  rules: GroupRule[];
  analytics: boolean;
  /** Pages by month over the last 16 full months, for the decay heatmap. */
  decay: DecayMatrix | null;
};

const day = (v: Date | string) =>
  v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const normalPath = (p: string) => {
  const path = p.toLowerCase().split(/[?#]/)[0]!;
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
};

export async function rulesFor(siteId: number): Promise<GroupRule[]> {
  const list = await rows<{ id: number; name: string; patterns: string }>(
    "SELECT id, name, patterns FROM content_groups WHERE site_id = ? ORDER BY id",
    [siteId],
  ).catch(() => []);
  return list.map((r) => ({
    id: Number(r.id),
    name: r.name,
    patterns: (() => {
      try {
        return (JSON.parse(r.patterns) as string[]).filter((p) => typeof p === "string");
      } catch {
        return [];
      }
    })(),
  }));
}

async function brandTermsFor(userId: number, siteId: number, url: string): Promise<string[]> {
  const { latestGapReport } = await import("./reports.server");
  const report = await latestGapReport(userId, siteId).catch(() => null);
  const { brandFromUrl, parseBrandTerms } = await import("../visibility-gap");
  if (report && report.site.id === siteId && report.settings.brandTerms.length)
    return report.settings.brandTerms;
  return parseBrandTerms(brandFromUrl(url));
}

export async function groupsForSite(userId: number, siteId: number): Promise<ContentGroupsState> {
  const site = await first<{ url: string }>("SELECT url FROM sites WHERE id = ?", [siteId]);
  const rules = await rulesFor(siteId);
  const empty: ContentGroupsState = {
    siteUrl: site?.url ?? null,
    windows: null,
    pages: [],
    searches: [],
    files: null,
    rules,
    analytics: false,
    decay: null,
  };
  if (!site) return empty;
  const weeks = (
    await rows<{ week: Date | string }>(
      `SELECT DISTINCT week FROM gsc_weekly_rows
        WHERE site_id = ? AND dim = 'page' AND item <> '' ORDER BY week DESC LIMIT 8`,
      [siteId],
    )
  ).map((w) => day(w.week));
  if (!weeks.length) return empty;
  const nowFrom = weeks[Math.min(3, weeks.length - 1)]!;
  const compared = weeks.length >= 8;
  const prevFrom = compared ? weeks[7]! : nowFrom;
  const data = await rows<{
    dim: string;
    item: string;
    nc: number;
    ni: number;
    np: number;
    pc: number;
    pi: number;
    pp: number;
  }>(
    `SELECT dim, item,
            SUM(CASE WHEN week >= ? THEN clicks ELSE 0 END) AS nc,
            SUM(CASE WHEN week >= ? THEN impressions ELSE 0 END) AS ni,
            SUM(CASE WHEN week >= ? THEN position * impressions ELSE 0 END) AS np,
            SUM(CASE WHEN week < ? THEN clicks ELSE 0 END) AS pc,
            SUM(CASE WHEN week < ? THEN impressions ELSE 0 END) AS pi,
            SUM(CASE WHEN week < ? THEN position * impressions ELSE 0 END) AS pp
       FROM gsc_weekly_rows
      WHERE site_id = ? AND week >= ? AND item <> '' AND dim IN ('page', 'query')
      GROUP BY dim, item_hash, item`,
    [nowFrom, nowFrom, nowFrom, nowFrom, nowFrom, nowFrom, siteId, prevFrom],
  );
  const stat = (r: (typeof data)[0]): ItemStat => ({
    key: r.item,
    now: {
      clicks: Number(r.nc),
      impressions: Number(r.ni),
      position: Number(r.ni) ? Number(r.np) / Number(r.ni) : 0,
    },
    prev: {
      clicks: Number(r.pc),
      impressions: Number(r.pi),
      position: Number(r.pi) ? Number(r.pp) / Number(r.pi) : 0,
    },
  });
  const pages = data.filter((r) => r.dim === "page").map(stat);
  const searches = data.filter((r) => r.dim === "query").map(stat);

  // Organic visits and key events per landing page, when Analytics is connected.
  const { latestReportFor } = await import("./analytics.server");
  const ga = await latestReportFor(siteId).catch(() => null);
  if (ga) {
    const byPath = new Map(ga.organic.pages.map((p) => [normalPath(p.page), p]));
    for (const p of pages) {
      if (isFile(p.key)) continue; // Analytics cannot see a file, so no zero is shown as a fact.
      const hit = byPath.get(normalPath(pathOf(p.key)));
      p.sessions = hit?.sessions ?? 0;
      p.prevSessions = hit?.prevSessions ?? 0;
      p.keyEvents = hit?.keyEvents ?? 0;
    }
  }

  const fileRows = pages.filter((p) => isFile(p.key) && p.now.clicks > 0);
  const brandTerms = await brandTermsFor(userId, siteId, site.url);
  return {
    ...empty,
    windows: {
      now: [nowFrom, addDays(weeks[0]!, 6)],
      prev: compared ? [prevFrom, addDays(weeks[4]!, 6)] : null,
    },
    pages: byClicks(groupPages(pages, rules, compared)),
    searches: byClicks(groupQueries(searches, brandTerms, compared)),
    files: fileRows.length
      ? {
          count: fileRows.length,
          clicks: fileRows.reduce((n, p) => n + p.now.clicks, 0),
          top: fileRows
            .sort((a, b) => b.now.clicks - a.now.clicks)
            .slice(0, 10)
            .map((p) => ({ url: p.key, clicks: p.now.clicks })),
        }
      : null,
    analytics: Boolean(ga),
    decay: await decayFor(siteId),
  };
}

/** Clicks per page per month over the last 16 full months, from the weekly archive. */
export async function decayFor(siteId: number, today = new Date().toISOString().slice(0, 10)) {
  const months = lastMonths(today);
  const cells = await rows<{ item: string; m: string; clicks: number }>(
    `SELECT item, DATE_FORMAT(week, '%Y-%m') AS m, SUM(clicks) AS clicks
       FROM gsc_weekly_rows
      WHERE site_id = ? AND dim = 'page' AND item <> '' AND week >= ? AND week < ?
      GROUP BY item_hash, item, m`,
    [siteId, `${months[0]}-01`, `${today.slice(0, 7)}-01`],
  );
  if (!cells.length) return null;
  // Months before the archive starts are not zero clicks: they are left out.
  const first = cells.map((c) => c.m).sort()[0]!;
  return decayMatrix(
    cells.map((c) => ({ page: c.item, month: c.m, clicks: Number(c.clicks) })),
    months.filter((m) => m >= first),
  );
}

export async function contentGroupsState(user: User): Promise<ContentGroupsState | null> {
  const siteId = await activeSiteId(user.id);
  if (!siteId) return null;
  return groupsForSite(user.id, siteId);
}

const MAX_GROUPS = 50;
const MAX_PATTERNS = 20;

/** Adds or changes one of the owner's groups. */
export async function saveGroup(user: User, input: GroupRule): Promise<void> {
  const siteId = await activeSiteId(user.id);
  if (!siteId) throw new GroupsError("Add a site first.");
  const name = input.name.trim().slice(0, 60);
  if (!name) throw new GroupsError("Give the group a name.");
  const patterns = [...new Set(input.patterns.map((p) => p.trim()).filter(Boolean))];
  if (!patterns.length) throw new GroupsError("Add at least one address pattern.");
  if (patterns.length > MAX_PATTERNS)
    throw new GroupsError(`A group can have up to ${MAX_PATTERNS} patterns.`);
  const bad = patterns.find((p) => !validPattern(p));
  if (bad) throw new GroupsError(`"${bad}" would match the whole site. Use part of an address.`);
  if (input.id) {
    const done = await exec(
      "UPDATE content_groups SET name = ?, patterns = ? WHERE id = ? AND site_id = ?",
      [name, JSON.stringify(patterns), input.id, siteId],
    );
    if (!done.affectedRows) throw new GroupsError("That group no longer exists.");
    return;
  }
  const n = await first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM content_groups WHERE site_id = ?",
    [siteId],
  );
  if (Number(n?.n ?? 0) >= MAX_GROUPS)
    throw new GroupsError(`You can have up to ${MAX_GROUPS} groups per site.`);
  await exec(
    "INSERT INTO content_groups (site_id, name, patterns, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP())",
    [siteId, name, JSON.stringify(patterns)],
  );
}

export async function deleteGroup(user: User, id: number): Promise<void> {
  const siteId = await activeSiteId(user.id);
  if (!siteId) return;
  await exec("DELETE FROM content_groups WHERE id = ? AND site_id = ?", [id, siteId]);
}
