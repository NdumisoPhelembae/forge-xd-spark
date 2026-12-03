// Progress tab logic: weekly clicks over 16 months, the brand search trend,
// "what I did, what happened" events lined up with clicks, and a goal with a
// straight line forecast. Pure functions, safe on the client and the server.
// Rules: docs/seo-tool-build-guide.md, Progress section.
import { isBranded } from "./visibility-gap";

export type DayRow = { date: string; clicks: number; impressions: number };
export type Period = { start: string; clicks: number; impressions: number };

/** Monday of the week a date falls in (ISO weeks), as YYYY-MM-DD. */
export function weekOf(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

/** Whole weeks only: a week missing days at either end is left out, so it never looks like a dip. */
export function toWeeks(days: DayRow[]): Period[] {
  const map = new Map<string, Period & { days: number }>();
  for (const d of days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) continue;
    const key = weekOf(d.date);
    const w = map.get(key) ?? { start: key, clicks: 0, impressions: 0, days: 0 };
    w.clicks += d.clicks;
    w.impressions += d.impressions;
    w.days += 1;
    map.set(key, w);
  }
  return [...map.values()]
    .filter((w) => w.days === 7)
    .sort((a, b) => a.start.localeCompare(b.start))
    .map(({ start, clicks, impressions }) => ({ start, clicks, impressions }));
}

/** Calendar months, YYYY-MM-01. The first and last may be partial; `days` says how many. */
export function toMonths(days: DayRow[]): Array<Period & { days: number }> {
  const map = new Map<string, Period & { days: number }>();
  for (const d of days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) continue;
    const key = `${d.date.slice(0, 7)}-01`;
    const m = map.get(key) ?? { start: key, clicks: 0, impressions: 0, days: 0 };
    m.clicks += d.clicks;
    m.impressions += d.impressions;
    m.days += 1;
    map.set(key, m);
  }
  return [...map.values()].sort((a, b) => a.start.localeCompare(b.start));
}

/** Search Console regular expression (RE2) matching any brand term, case ignored. */
export function brandRegex(terms: string[]): string | null {
  const clean = terms.map((t) => t.trim()).filter(Boolean);
  if (!clean.length) return null;
  const escaped = clean.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return `(?i)(${escaped.join("|")})`;
}

export type QueryTotals = { key: string; clicks: number; impressions: number };

export type BrandSearch = {
  terms: string[];
  /** Brand searches by month, 16 months (a floor: Google hides rare searches). */
  months: Array<Period & { days: number }>;
  now: { clicks: number; impressions: number };
  before: { clicks: number; impressions: number };
  /** Share of all clicks in the last 28 days that came from brand searches. */
  share: number | null;
  top: Array<{ query: string; clicks: number; impressions: number; clicksBefore: number }>;
};

export function brandSearch(input: {
  terms: string[];
  days: DayRow[];
  queriesNow: QueryTotals[];
  queriesBefore: QueryTotals[];
  totalClicksNow: number;
}): BrandSearch {
  const branded = (rows: QueryTotals[]) => rows.filter((r) => isBranded(r.key, input.terms));
  const sum = (rows: QueryTotals[]) => ({
    clicks: rows.reduce((s, r) => s + r.clicks, 0),
    impressions: rows.reduce((s, r) => s + r.impressions, 0),
  });
  const nowRows = branded(input.queriesNow);
  const beforeRows = new Map(branded(input.queriesBefore).map((r) => [r.key, r]));
  const now = sum(nowRows);
  return {
    terms: input.terms,
    months: toMonths(input.days),
    now,
    before: sum([...beforeRows.values()]),
    share: input.totalClicksNow > 0 ? now.clicks / input.totalClicksNow : null,
    top: [...nowRows]
      .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
      .slice(0, 10)
      .map((r) => ({
        query: r.key,
        clicks: r.clicks,
        impressions: r.impressions,
        clicksBefore: beforeRows.get(r.key)?.clicks ?? 0,
      })),
  };
}

// ---------- what I did, what happened ----------

export type EventKind =
  "change" | "ctr_start" | "ctr_result" | "brief" | "published" | "done" | "note";

export type ProgressEvent = {
  on: string;
  kind: EventKind;
  title: string;
  detail: string;
};

export type EventEffect = {
  /** Site clicks in the 4 whole weeks before the event's week and the 4 after it. */
  before: number;
  after: number;
  change: number | null;
};

/** Site clicks around an event: the 4 weeks before its week against the 4 after. Null until 4 after exist. */
export function effectOf(on: string, weeks: Period[]): EventEffect | null {
  const week = weekOf(on);
  const i = weeks.findIndex((w) => w.start === week);
  if (i < 4 || i + 4 >= weeks.length) return null;
  const before = weeks.slice(i - 4, i).reduce((s, w) => s + w.clicks, 0);
  const after = weeks.slice(i + 1, i + 5).reduce((s, w) => s + w.clicks, 0);
  return { before, after, change: before > 0 ? after / before - 1 : null };
}

// ---------- goals ----------

export type GoalMetric = "clicks" | "impressions";

export type Goal = {
  metric: GoalMetric;
  /** The metric over the 28 days before the goal was set. */
  baseline: number;
  target: number;
  targetDate: string;
  setOn: string;
};

export type Forecast = {
  /** Projected 28 day total at the target date, from the trend of the last 12 weeks. */
  projected: number;
  /** Change per week in the weekly total, from the same trend. */
  perWeek: number;
};

/** Straight line through the last 12 whole weeks, projected to a date. */
export function forecast(weeks: Period[], metric: GoalMetric, targetDate: string): Forecast | null {
  const recent = weeks.slice(-12);
  if (recent.length < 6) return null;
  const ys = recent.map((w) => w[metric]);
  const n = ys.length;
  const meanX = (n - 1) / 2;
  const meanY = ys.reduce((s, y) => s + y, 0) / n;
  let num = 0;
  let den = 0;
  ys.forEach((y, x) => {
    num += (x - meanX) * (y - meanY);
    den += (x - meanX) ** 2;
  });
  const slope = den ? num / den : 0;
  const last = recent[n - 1]!.start;
  const weeksAhead =
    (new Date(`${targetDate}T00:00:00Z`).getTime() - new Date(`${last}T00:00:00Z`).getTime()) /
    (7 * 86_400_000);
  // The 28 days ending at the target date are the 4 weeks ending there.
  const at = (k: number) => Math.max(0, meanY + slope * (n - 1 - meanX + k));
  const projected = [0, 1, 2, 3].reduce((s, back) => s + at(weeksAhead - back), 0);
  return { projected: Math.round(projected), perWeek: Math.round(slope * 10) / 10 };
}

export type GoalStatus = {
  current: number;
  /** Share of the way from baseline to target, 0 to 1 (can pass 1). */
  progress: number;
  state: "reached" | "on_track" | "behind" | "missed";
  daysLeft: number;
  forecast: Forecast | null;
};

export function goalStatus(
  goal: Goal,
  current: number,
  weeks: Period[],
  today = new Date().toISOString().slice(0, 10),
): GoalStatus {
  const span = goal.target - goal.baseline;
  const progress = span !== 0 ? (current - goal.baseline) / span : current >= goal.target ? 1 : 0;
  const daysLeft = Math.round(
    (new Date(`${goal.targetDate}T00:00:00Z`).getTime() -
      new Date(`${today}T00:00:00Z`).getTime()) /
      86_400_000,
  );
  const f = forecast(weeks, goal.metric, goal.targetDate);
  const state =
    current >= goal.target
      ? "reached"
      : daysLeft < 0
        ? "missed"
        : f && f.projected >= goal.target
          ? "on_track"
          : "behind";
  return { current, progress, state, daysLeft, forecast: f };
}

/** Checks a goal typed by a person. Returns an error message, or null when it is fine. */
export function goalProblem(input: {
  metric: unknown;
  target: unknown;
  targetDate: unknown;
  baseline: number;
  today?: string;
}): string | null {
  if (input.metric !== "clicks" && input.metric !== "impressions")
    return "Choose clicks or impressions.";
  const target = Number(input.target);
  if (!Number.isFinite(target) || target <= 0) return "Enter a target above zero.";
  if (target <= input.baseline)
    return `Set a target above your last 28 days (${Math.round(input.baseline).toLocaleString("en-GB")}).`;
  const date = String(input.targetDate ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))
    return "Choose a target date.";
  const today = input.today ?? new Date().toISOString().slice(0, 10);
  const days = (Date.parse(date) - Date.parse(today)) / 86_400_000;
  if (days < 28) return "Pick a date at least four weeks away: search results take time to move.";
  if (days > 730) return "Pick a date within two years.";
  return null;
}
