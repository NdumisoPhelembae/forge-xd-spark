// Backlinks (logic: src/lib/backlinks.ts). Live calls only, because the
// Backlinks data has no queue (Ndumiso approved this exception, 4 December
// 2026). Each part refreshes on its own schedule once the site has opened the
// Backlinks tab, through the monthly budget check. Server only.
import { exec, first, rows } from "./db.server";
import * as dfs from "./dataforseo.server";
import { activeSiteId } from "./sites.server";
import { planFor, type PlanId } from "../plans";
import { siteHost } from "../ai-answers";
import {
  backlinksAvailable,
  backlinksPro,
  isBroken,
  KIND_ESTIMATE,
  kindsFor,
  outreachList,
  parseBulkDomains,
  parseDomains,
  parseGap,
  parsePages,
  parseSummary,
  parseTimeseries,
  REFRESH_DAYS,
  suggestRedirect,
  type BacklinkKind,
  type BrokenTarget,
  type GapDomain,
  type LinkedPage,
  type LinkingDomain,
  type Summary,
  type WeekPoint,
} from "../backlinks";

export class BacklinksError extends Error {}

type User = { id: number; plan: PlanId };
type StatusFetcher = (url: string) => Promise<number | null>;

/** The page's status as our crawler sees it, without following redirects. */
async function liveStatus(url: string): Promise<number | null> {
  const { fetchOnce } = await import("../page-fetch.server");
  const r = await fetchOnce(url).catch(() => null);
  return r && r.ok ? r.status : null;
}

const day = (offset: number) =>
  new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
const stamp = (d: string) => `${d} 00:00:00 +00:00`;

async function site(siteId: number) {
  return first<{ id: number; user_id: number; url: string; plan: string }>(
    "SELECT s.id, s.user_id, s.url, u.plan FROM sites s JOIN users u ON u.id = s.user_id WHERE s.id = ?",
    [siteId],
  );
}

async function save(siteId: number, kind: BacklinkKind, data: unknown): Promise<void> {
  await exec(
    `INSERT INTO backlink_data (site_id, kind, data, fetched_at) VALUES (?, ?, ?, UTC_TIMESTAMP())
      ON DUPLICATE KEY UPDATE data = VALUES(data), fetched_at = VALUES(fetched_at)`,
    [siteId, kind, JSON.stringify(data)],
  );
}

async function call(
  userId: number,
  plan: PlanId,
  path: string,
  body: unknown,
  estimate: number,
  f: typeof fetch,
): Promise<unknown> {
  const { monthlyBudget } = await import("./matrix.server");
  await dfs.checkBudget(userId, monthlyBudget(plan), estimate, "backlinks");
  const { cost, tasks } = await dfs.dfs(path, [body], f);
  await dfs.recordSpend(userId, cost, "backlinks");
  const t = tasks[0];
  if (!t || t.status_code !== 20000) {
    console.error("Link data refused:", t?.status_code, t?.status_message);
    throw new BacklinksError(dfs.publicDfsMessage(200, t?.status_code));
  }
  return t.result?.[0] ?? null;
}

async function competitorsOf(siteId: number): Promise<string[]> {
  const row = await first<{ competitors: string }>(
    "SELECT competitors FROM matrix_settings WHERE site_id = ?",
    [siteId],
  );
  try {
    return row ? (JSON.parse(row.competitors) as string[]).map(siteHost).slice(0, 3) : [];
  } catch {
    return [];
  }
}

/** Broken page addresses from the latest site audit. */
async function auditBroken(siteId: number): Promise<string[]> {
  const latest = await first<{ result: string }>(
    "SELECT result FROM site_crawls WHERE site_id = ? AND status = 'done' AND result IS NOT NULL ORDER BY id DESC LIMIT 1",
    [siteId],
  );
  if (!latest) return [];
  try {
    const r = JSON.parse(latest.result) as import("../site-audit").AuditResult;
    return r.groups
      .filter((g) => g.type === "broken_page")
      .flatMap((g) => g.issues.map((i) => i.url));
  } catch {
    return [];
  }
}

const CHECK_PAGES = 150;

/** Refreshes one part for a site. */
export async function refreshKind(
  siteId: number,
  kind: BacklinkKind,
  f: typeof fetch = fetch,
  status: StatusFetcher = liveStatus,
): Promise<void> {
  const s = await site(siteId);
  if (!s) return;
  const plan = planFor(s.plan).id;
  if (!kindsFor(plan).includes(kind)) return;
  const target = siteHost(s.url);
  const go = (path: string, body: unknown) =>
    call(s.user_id, plan, path, body, KIND_ESTIMATE[kind], f);

  if (kind === "summary") {
    const r = await go("/backlinks/summary/live", {
      target,
      include_subdomains: true,
      internal_list_limit: 1,
    });
    await save(siteId, kind, parseSummary(r));
  } else if (kind === "timeseries") {
    const r = await go("/backlinks/timeseries_new_lost_summary/live", {
      target,
      date_from: day(365),
      date_to: day(0),
      group_range: "week",
    });
    await save(siteId, kind, parseTimeseries(r));
  } else if (kind === "new" || kind === "lost") {
    const r = await go("/backlinks/referring_domains/live", {
      target,
      backlinks_status_type: kind === "new" ? "live" : "lost",
      filters: [kind === "new" ? "first_seen" : "lost_date", ">", stamp(day(30))],
      order_by: ["rank,desc"],
      limit: 100,
      internal_list_limit: 1,
    });
    await save(siteId, kind, parseDomains(r));
  } else if (kind === "pages") {
    const r = await go("/backlinks/domain_pages/live", {
      target,
      order_by: ["page_summary.referring_domains,desc"],
      limit: 1000,
      internal_list_limit: 1,
    });
    const pages = parsePages(r).filter((p) => p.referringDomains > 0);
    // Which linked pages are gone, checked by our own crawler (no paid data).
    const broken: Array<{ page: string; status: number; referringDomains: number }> = [];
    const toCheck = pages.slice(0, CHECK_PAGES);
    for (let i = 0; i < toCheck.length; i += 4) {
      const batch = toCheck.slice(i, i + 4);
      const statuses = await Promise.all(batch.map((p) => status(p.page)));
      batch.forEach((p, j) => {
        const st = statuses[j];
        if (st !== null && st !== undefined && isBroken(st))
          broken.push({ page: p.page, status: st, referringDomains: p.referringDomains });
      });
    }
    // Broken pages the audit found that were not in the list above.
    const known = new Set(pages.map((p) => p.page));
    const extra = (await auditBroken(siteId)).filter((u) => !known.has(u)).slice(0, 200);
    if (extra.length) {
      try {
        const bulk = parseBulkDomains(
          await call(
            s.user_id,
            plan,
            "/backlinks/bulk_referring_domains/live",
            { targets: extra },
            0.03,
            f,
          ),
        );
        for (const u of extra) {
          const n = bulk.get(u) ?? 0;
          if (n > 0) broken.push({ page: u, status: 404, referringDomains: n });
        }
      } catch (error) {
        console.warn("Links to audit broken pages skipped:", (error as Error).message);
      }
    }
    const { pageClicksMonthly } = await import("./page-data.server");
    const clicks = await pageClicksMonthly(siteId).catch(() => new Map<string, number>());
    const brokenSet = new Set(broken.map((b) => b.page));
    const live = [
      ...[...clicks].map(([key, c]) => ({ url: `https://${key}`, clicks: c })),
      ...pages.filter((p) => !brokenSet.has(p.page)).map((p) => ({ url: p.page, clicks: 0 })),
    ].filter((p) => !brokenSet.has(p.url));
    const targets: BrokenTarget[] = broken
      .map((b) => ({ ...b, redirectTo: suggestRedirect(b.page, live) }))
      .sort((a, b) => b.referringDomains - a.referringDomains);
    await save(siteId, kind, { pages: pages.slice(0, 1000), broken: targets });
  } else if (kind === "gap") {
    const competitors = await competitorsOf(siteId);
    if (!competitors.length) {
      await save(siteId, kind, { competitors, list: [] });
      return;
    }
    const r = await go("/backlinks/domain_intersection/live", {
      targets: Object.fromEntries(competitors.map((c, i) => [String(i + 1), c])),
      exclude_targets: [target],
      intersection_mode: "all",
      limit: 300,
    });
    await save(siteId, kind, {
      competitors,
      list: outreachList(parseGap(r, competitors.length)),
    });
  }
}

/** Refreshes every part that is due for a site. Returns how many were refreshed. */
export async function refreshDue(
  siteId: number,
  f: typeof fetch = fetch,
  status: StatusFetcher = liveStatus,
): Promise<number> {
  if (!dfs.dfsConfigured()) return 0;
  const s = await site(siteId);
  if (!s) return 0;
  const plan = planFor(s.plan).id;
  const have = new Map(
    (
      await rows<{ kind: string; fetched_at: Date | string }>(
        "SELECT kind, fetched_at FROM backlink_data WHERE site_id = ?",
        [siteId],
      )
    ).map((r) => [r.kind, new Date(r.fetched_at).getTime()]),
  );
  // The competitor gap is redone as soon as the tracked competitors change.
  let competitorsChanged = false;
  if (kindsFor(plan).includes("gap") && have.has("gap")) {
    const stored = await first<{ data: string }>(
      "SELECT data FROM backlink_data WHERE site_id = ? AND kind = 'gap'",
      [siteId],
    );
    const before = (() => {
      try {
        return (
          (JSON.parse(stored?.data ?? "null") as { competitors?: string[] } | null)?.competitors ??
          []
        ).join(",");
      } catch {
        return "";
      }
    })();
    competitorsChanged = before !== (await competitorsOf(siteId)).join(",");
  }
  let done = 0;
  for (const kind of kindsFor(plan)) {
    const at = have.get(kind);
    const fresh = at && Date.now() - at < REFRESH_DAYS[kind] * 86_400_000 - 3_600_000;
    if (fresh && !(kind === "gap" && competitorsChanged)) continue;
    try {
      await refreshKind(siteId, kind, f, status);
      done += 1;
    } catch (error) {
      console.warn(`Backlinks ${kind} for site ${siteId} not refreshed:`, (error as Error).message);
      await retryTomorrow(siteId, kind);
      // A spending cap reached stops the rest for now.
      if (error instanceof dfs.DfsError) break;
    }
  }
  return done;
}

/**
 * A part that failed is tried again in a day, not every hour, so a lasting
 * error never keeps spending. Its last good data stays.
 */
async function retryTomorrow(siteId: number, kind: BacklinkKind): Promise<void> {
  const back = REFRESH_DAYS[kind] - 1;
  await exec(
    `INSERT INTO backlink_data (site_id, kind, data, fetched_at)
      VALUES (?, ?, 'null', UTC_TIMESTAMP() - INTERVAL ? DAY)
      ON DUPLICATE KEY UPDATE fetched_at = UTC_TIMESTAMP() - INTERVAL ? DAY`,
    [siteId, kind, back, back],
  );
}

const refreshing = new Set<number>();

/** Starts a site's first pull in the background, once. */
function startFirst(siteId: number): void {
  if (refreshing.has(siteId)) return;
  refreshing.add(siteId);
  void refreshDue(siteId)
    .catch((e) => console.warn("Backlinks first pull failed:", e))
    .finally(() => refreshing.delete(siteId));
}

/** Hourly: refresh due parts for sites that have opened the Backlinks tab, up to `batch` sites. */
export async function refreshAllDue(batch = 10, f: typeof fetch = fetch): Promise<void> {
  if (!dfs.dfsConfigured()) return;
  const sites = await rows<{ site_id: number }>(
    `SELECT b.site_id FROM backlink_data b JOIN sites s ON s.id = b.site_id JOIN users u ON u.id = s.user_id
      WHERE u.plan <> 'free' GROUP BY b.site_id ORDER BY MIN(b.fetched_at)`,
  );
  let refreshed = 0;
  for (const d of sites) {
    if (refreshed >= batch) break;
    if ((await refreshDue(Number(d.site_id), f)) > 0) refreshed += 1;
  }
}

// ---------- reading ----------

export type BacklinksState = {
  available: boolean;
  pro: boolean;
  siteUrl: string | null;
  /** True while the first pull is running. */
  gathering: boolean;
  summary: Summary | null;
  weeks: WeekPoint[];
  newDomains: LinkingDomain[];
  lostDomains: LinkingDomain[];
  broken: BrokenTarget[];
  topPages: LinkedPage[];
  gap: { competitors: string[]; list: GapDomain[] } | null;
  checked: Partial<Record<BacklinkKind, string>>;
};

async function load(siteId: number): Promise<Map<string, { data: unknown; at: string }>> {
  const out = new Map<string, { data: unknown; at: string }>();
  for (const r of await rows<{ kind: string; data: string; fetched_at: Date | string }>(
    "SELECT kind, data, fetched_at FROM backlink_data WHERE site_id = ?",
    [siteId],
  )) {
    try {
      out.set(r.kind, { data: JSON.parse(r.data), at: new Date(r.fetched_at).toISOString() });
    } catch {
      // A broken row is refreshed on the next run.
    }
  }
  return out;
}

export async function backlinksState(user: User, forSite?: number): Promise<BacklinksState> {
  const plan = planFor(user.plan).id;
  const empty: BacklinksState = {
    available: backlinksAvailable(plan),
    pro: backlinksPro(plan),
    siteUrl: null,
    gathering: false,
    summary: null,
    weeks: [],
    newDomains: [],
    lostDomains: [],
    broken: [],
    topPages: [],
    gap: null,
    checked: {},
  };
  if (!empty.available) return empty;
  const siteId = forSite ?? (await activeSiteId(user.id));
  if (!siteId) return empty;
  const s = await first<{ url: string }>("SELECT url FROM sites WHERE id = ?", [siteId]);
  if (!s) return empty;
  const data = await load(siteId);
  if (!data.size && dfs.dfsConfigured()) startFirst(siteId);
  const get = <T>(k: BacklinkKind, fallback: T): T => (data.get(k)?.data as T) ?? fallback;
  const pages = get<{ pages: LinkedPage[]; broken: BrokenTarget[] }>("pages", {
    pages: [],
    broken: [],
  });
  return {
    ...empty,
    siteUrl: s.url,
    gathering: data.size < kindsFor(plan).length && (refreshing.has(siteId) || !data.size),
    summary: get<Summary | null>("summary", null),
    weeks: get<WeekPoint[]>("timeseries", []).slice(-52),
    newDomains: get<LinkingDomain[]>("new", []).slice(0, 50),
    lostDomains: get<LinkingDomain[]>("lost", []).slice(0, 50),
    broken: pages.broken,
    topPages: empty.pro ? pages.pages.slice(0, 25) : [],
    gap: empty.pro ? get<{ competitors: string[]; list: GapDomain[] } | null>("gap", null) : null,
    checked: Object.fromEntries([...data].map(([k, v]) => [k, v.at])),
  };
}

/** Broken pages with links, for This week and the site audit. */
export async function brokenWithLinks(siteId: number): Promise<BrokenTarget[]> {
  const r = await first<{ data: string }>(
    "SELECT data FROM backlink_data WHERE site_id = ? AND kind = 'pages'",
    [siteId],
  );
  if (!r) return [];
  try {
    return (JSON.parse(r.data) as { broken: BrokenTarget[] }).broken ?? [];
  } catch {
    return [];
  }
}

/** Sites linking to one page (Pro and above), for the page profile. */
export async function linksToPage(siteId: number, url: string): Promise<number | null> {
  const r = await first<{ data: string }>(
    "SELECT data FROM backlink_data WHERE site_id = ? AND kind = 'pages'",
    [siteId],
  );
  if (!r) return null;
  try {
    const { pageKey } = await import("./page-data.server");
    const want = pageKey(url);
    const pages = (JSON.parse(r.data) as { pages: LinkedPage[] }).pages ?? [];
    return pages.find((p) => pageKey(p.page) === want)?.referringDomains ?? 0;
  } catch {
    return null;
  }
}
