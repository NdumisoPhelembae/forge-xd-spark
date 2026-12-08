// Progress tab: weekly clicks with "what I did, what happened" events, a goal
// with its forecast, and the brand search trend. Data comes from the Search
// Console trends pull (gsc-trends.server.ts) and the site's own logs. Starter
// and above, like Opportunities. Server only. Logic: src/lib/progress.ts.
import { exec, first, rows } from "./db.server";
import type { PlanId } from "../plans";
import {
  effectOf,
  goalProblem,
  goalStatus,
  type BrandSearch,
  type EventEffect,
  type Goal,
  type GoalStatus,
  type Period,
  type ProgressEvent,
} from "../progress";

export class ProgressError extends Error {}

export type ProgressState = {
  available: boolean;
  connected: boolean;
  siteUrl: string | null;
  fetchedAt: string | null;
  /** The trends pull predates weekly data; a fresh one is on its way. */
  updating: boolean;
  weekly: Period[];
  events: Array<ProgressEvent & { effect: EventEffect | null }>;
  goal: (Goal & { status: GoalStatus }) | null;
  /** The last 28 days, for the goal form. */
  last28: { clicks: number; impressions: number } | null;
  brand: BrandSearch | null;
  /** Google ranking updates in the last 16 months, drawn on the timeline (details are in the Google updates tab). */
  updates: Array<{ title: string; begin: string }>;
  /** What improved since the site was added: clicks, impressions, page one, AI and search features. */
  sinceJoined: import("./since-joined.server").SinceJoined | null;
};

const FIELD: Record<string, string> = {
  title: "title",
  meta: "meta description",
  h1: "main heading",
  canonical: "canonical",
  noindex: "indexing setting",
  status: "status code",
  redirect: "redirect",
  words: "content length",
  links_out: "internal links",
};

const iso = (v: Date | string) =>
  v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);

function pathOf(url: string): string {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return url;
  }
}

/** Everything done on the site in the last 16 months, newest first. */
export async function eventsFor(siteId: number): Promise<ProgressEvent[]> {
  const since = "UTC_DATE() - INTERVAL 480 DAY";
  const { doneFor } = await import("./actions.server");
  const done = await doneFor(siteId, 200).catch(() => []);
  const [changes, tests, briefs, published, notes] = await Promise.all([
    rows<{ url: string; field: string; detected_on: Date | string; new_value: string }>(
      `SELECT url, field, detected_on, new_value FROM page_changes
        WHERE site_id = ? AND detected_on >= ${since} ORDER BY detected_on DESC LIMIT 300`,
      [siteId],
    ),
    rows<{
      keyword: string;
      page_url: string;
      started_on: Date | string;
      measure_on: Date | string;
      status: string;
      measured_at: Date | string | null;
    }>(
      `SELECT keyword, page_url, started_on, measure_on, status, measured_at FROM ctr_tests
        WHERE site_id = ? AND status <> 'replaced' AND started_on >= ${since}
        ORDER BY started_on DESC LIMIT 200`,
      [siteId],
    ),
    rows<{ keyword: string; created_at: Date | string }>(
      `SELECT keyword, created_at FROM content_briefs
        WHERE site_id = ? AND status = 'ready' AND created_at >= ${since}
        ORDER BY created_at DESC LIMIT 100`,
      [siteId],
    ),
    rows<{ headline: string; publish_on: Date | string; url: string }>(
      `SELECT headline, publish_on, url FROM calendar_items
        WHERE site_id = ? AND status = 'Published' AND publish_on IS NOT NULL AND publish_on >= ${since}
          AND publish_on <= UTC_DATE()
        ORDER BY publish_on DESC LIMIT 200`,
      [siteId],
    ),
    // Work logged by hand (also the notes on the Google updates graph).
    rows<{ noted_on: Date | string; text: string }>(
      `SELECT noted_on, text FROM site_notes WHERE site_id = ? AND noted_on >= ${since}
        ORDER BY noted_on DESC LIMIT 200`,
      [siteId],
    ).catch(() => []),
  ]);
  const verdict: Record<string, string> = {
    on_track: "worked: now on track",
    rewrite: "needs a second rewrite",
    visibility_up: "impressions up, click rate held",
  };
  const events: ProgressEvent[] = [
    ...changes.map((c) => ({
      on: iso(c.detected_on),
      kind: "change" as const,
      title: `Changed the ${FIELD[c.field] ?? c.field} on ${pathOf(c.url)}`,
      detail: c.new_value ? `New: ${c.new_value.slice(0, 160)}` : "",
    })),
    ...tests.map((t) => ({
      on: iso(t.started_on),
      kind: "ctr_start" as const,
      title: `CTR rewrite for "${t.keyword}"`,
      detail: pathOf(t.page_url),
    })),
    ...tests
      .filter((t) => t.measured_at && verdict[t.status])
      .map((t) => ({
        on: iso(t.measure_on),
        kind: "ctr_result" as const,
        title: `CTR result for "${t.keyword}": ${verdict[t.status]}`,
        detail: pathOf(t.page_url),
      })),
    ...briefs.map((b) => ({
      on: iso(b.created_at),
      kind: "brief" as const,
      title: `Content brief for "${b.keyword}"`,
      detail: "",
    })),
    ...done.map((d) => ({
      on: d.doneOn,
      kind: "done" as const,
      title: `Done: ${d.title}`,
      detail: d.check.verdict === "waiting" ? "" : d.check.sentence,
    })),
    ...notes.map((n) => ({
      on: iso(n.noted_on),
      kind: "note" as const,
      title: n.text,
      detail: "",
    })),
    ...published.map((p) => ({
      on: iso(p.publish_on),
      kind: "published" as const,
      title: `Published "${p.headline}"`,
      detail: p.url ? pathOf(p.url) : "",
    })),
  ];
  // Nothing dated after today: a calendar date can be set ahead of time.
  const today = new Date().toISOString().slice(0, 10);
  return events.filter((e) => e.on <= today).sort((a, b) => b.on.localeCompare(a.on));
}

async function goalFor(siteId: number): Promise<Goal | null> {
  const g = await first<{
    metric: string;
    baseline: number;
    target: number;
    target_date: Date | string;
    set_on: Date | string;
  }>("SELECT metric, baseline, target, target_date, set_on FROM site_goals WHERE site_id = ?", [
    siteId,
  ]);
  if (!g) return null;
  return {
    metric: g.metric === "impressions" ? "impressions" : "clicks",
    baseline: Number(g.baseline),
    target: Number(g.target),
    targetDate: iso(g.target_date),
    setOn: iso(g.set_on),
  };
}

export async function progressFor(user: { id: number; plan: PlanId }): Promise<ProgressState> {
  const trends = await import("./gsc-trends.server");
  const { liveSite } = await import("./search-console.server");
  const site = await liveSite(user.id);
  const available = trends.trendsAvailable(user.plan);
  const base: ProgressState = {
    available,
    connected: Boolean(site),
    siteUrl: site?.url ?? null,
    fetchedAt: null,
    updating: false,
    weekly: [],
    events: [],
    goal: null,
    last28: null,
    brand: null,
    updates: [],
    sinceJoined: null,
  };
  if (!available || !site) return base;
  const siteId = Number(site.id);
  let stored = await trends.latestTrends(siteId);
  if (!stored) stored = await trends.refreshTrends(user.id, user.plan, siteId).catch(() => null);
  else if (!stored.trends.weekly) {
    base.updating = true;
    // Pulled before weekly data was kept: refresh in the background, at most every 10 minutes.
    if (Date.now() - new Date(stored.fetchedAt).getTime() > 10 * 60_000)
      void trends.refreshTrends(user.id, user.plan, siteId).catch(() => undefined);
  }
  const weekly = stored?.trends.weekly ?? [];
  const events = await eventsFor(siteId);
  const goal = await goalFor(siteId);
  const last28 = stored
    ? { clicks: stored.trends.now.clicks, impressions: stored.trends.now.impressions }
    : null;
  return {
    ...base,
    fetchedAt: stored?.fetchedAt ?? null,
    weekly,
    events: events.map((e) => ({ ...e, effect: effectOf(e.on, weekly) })),
    goal:
      goal && last28 ? { ...goal, status: goalStatus(goal, last28[goal.metric], weekly) } : null,
    last28,
    brand: stored?.trends.brand ?? null,
    updates: (await (await import("./google-updates.server")).recentUpdates().catch(() => [])).map(
      (u) => ({ title: u.title, begin: u.begin }),
    ),
    sinceJoined: await (
      await import("./since-joined.server")
    )
      .sinceJoined(siteId, user.id)
      .catch(() => null),
  };
}

export async function setGoal(
  user: { id: number; plan: PlanId },
  input: Record<string, unknown>,
): Promise<void> {
  const state = await progressFor(user);
  if (!state.available) throw new ProgressError("Goals are on Starter and above.");
  if (!state.connected || !state.last28)
    throw new ProgressError("Connect Search Console first, so the goal has a starting point.");
  const { liveSite } = await import("./search-console.server");
  const site = await liveSite(user.id);
  if (!site) throw new ProgressError("Add a site first.");
  const metric = input["metric"] === "impressions" ? "impressions" : "clicks";
  const baseline = state.last28[metric];
  const problem = goalProblem({
    metric: input["metric"],
    target: input["target"],
    targetDate: input["targetDate"],
    baseline,
  });
  if (problem) throw new ProgressError(problem);
  await exec(
    `INSERT INTO site_goals (site_id, metric, baseline, target, target_date, set_on)
     VALUES (?, ?, ?, ?, ?, UTC_DATE())
     ON DUPLICATE KEY UPDATE metric = VALUES(metric), baseline = VALUES(baseline),
       target = VALUES(target), target_date = VALUES(target_date), set_on = VALUES(set_on)`,
    [
      site.id,
      metric,
      Math.round(baseline),
      Math.round(Number(input["target"])),
      input["targetDate"],
    ],
  );
}

export async function clearGoal(user: { id: number }): Promise<void> {
  const { liveSite } = await import("./search-console.server");
  const site = await liveSite(user.id);
  if (site) await exec("DELETE FROM site_goals WHERE site_id = ?", [site.id]);
}
