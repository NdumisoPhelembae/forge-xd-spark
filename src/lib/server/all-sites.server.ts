// All sites (8 December 2026): every site on the account side by side, for
// owners with two or more sites (agencies above all): clicks over the latest
// 28 days against the 28 before, clicks a month missed in the Visibility Gap,
// Site Health, and the one thing to do first on each site. Built only from
// data the tool already keeps. Server only.
import { first, rows } from "./db.server";
import { listSites } from "./sites.server";
import type { PlanId } from "../plans";

type User = { id: number; plan: PlanId };

export type SiteRow = {
  id: number;
  url: string;
  connected: boolean;
  clicks: { now: number; before: number | null } | null;
  /** Clicks from Bing over the same windows, when Bing is connected. */
  bing: { now: number; before: number | null } | null;
  missedPerMonth: number | null;
  health: { value: number; before: number | null } | null;
  /** The first thing on the site's This week list. */
  first: { title: string; valueLabel: string; tab: string } | null;
};

export type AllSitesState = {
  sites: SiteRow[];
  totals: { clicks: number; before: number | null; missedPerMonth: number };
};

export async function clicksFor(siteId: number): Promise<SiteRow["clicks"]> {
  const span = await first<{ hi: Date | string | null }>(
    "SELECT MAX(day) AS hi FROM gsc_daily WHERE site_id = ?",
    [siteId],
  );
  if (!span?.hi) return null;
  const hi =
    span.hi instanceof Date ? span.hi.toISOString().slice(0, 10) : String(span.hi).slice(0, 10);
  const r = await first<{ now: number; prior: number; nd: number; bd: number }>(
    `SELECT SUM(CASE WHEN day > ? - INTERVAL 28 DAY THEN clicks ELSE 0 END) AS now,
            SUM(CASE WHEN day <= ? - INTERVAL 28 DAY THEN clicks ELSE 0 END) AS prior,
            SUM(day > ? - INTERVAL 28 DAY) AS nd,
            SUM(day <= ? - INTERVAL 28 DAY) AS bd
       FROM gsc_daily WHERE site_id = ? AND day > ? - INTERVAL 56 DAY AND day <= ?`,
    [hi, hi, hi, hi, siteId, hi, hi],
  );
  if (!r) return null;
  return {
    now: Number(r.now ?? 0),
    before: Number(r.bd ?? 0) >= 21 ? Number(r.prior ?? 0) : null,
  };
}

async function siteRow(
  user: User,
  s: { id: number; url: string; gscProperty: string | null },
): Promise<SiteRow> {
  const settle = <T>(p: Promise<T>, fallback: T) => p.catch(() => fallback);
  const { latestGapReport } = await import("./reports.server");
  const { analyse } = await import("../visibility-gap");
  const { healthFor } = await import("./site-summary.server");
  const actions = await import("./actions.server");
  const { rankActions } = await import("../actions");
  const { bingClicks } = await import("./bing.server");
  const [clicks, bing, report, health, candidates, done] = await Promise.all([
    settle(clicksFor(s.id), null),
    settle(bingClicks(s.id), null),
    settle(latestGapReport(user.id, s.id), null),
    settle(healthFor(s.id), null),
    settle(actions.candidates(user, { id: s.id, url: s.url }), []),
    settle(
      rows<{ action_key: string }>(
        "SELECT action_key FROM actions_done WHERE site_id = ? AND done_on >= UTC_DATE() - INTERVAL 90 DAY",
        [s.id],
      ),
      [],
    ),
  ]);
  const top = rankActions(candidates, new Set(done.map((d) => d.action_key)), 1)[0];
  return {
    id: s.id,
    url: s.url,
    connected: Boolean(s.gscProperty),
    clicks,
    bing,
    missedPerMonth:
      report && report.site.id === s.id
        ? analyse(report.rows, report.settings).missedClicksPerMonth
        : null,
    health: health ? { value: health.value, before: health.before } : null,
    first: top ? { title: top.title, valueLabel: top.valueLabel, tab: top.tab } : null,
  };
}

export async function allSitesState(user: User): Promise<AllSitesState> {
  const list = await listSites(user.id);
  const sites = await Promise.all(list.map((s) => siteRow(user, s)));
  const counted = sites.filter((s) => s.clicks);
  const allBefore = counted.every((s) => s.clicks!.before !== null);
  return {
    sites,
    totals: {
      clicks: counted.reduce((n, s) => n + s.clicks!.now, 0),
      before:
        counted.length && allBefore
          ? counted.reduce((n, s) => n + (s.clicks!.before ?? 0), 0)
          : null,
      missedPerMonth: sites.reduce((n, s) => n + (s.missedPerMonth ?? 0), 0),
    },
  };
}
