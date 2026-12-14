// The admin's "SEO Audit app" tab (14 December 2026): what people do in the
// ForgeXD SEO Audit phone app, from the anonymous counts in app_events. Laid
// out like the GhostTraders tools analytics tab. Server only.
import { reportDayHour } from "../app-events";
import { placeForZone } from "../zone-country";

export const APP_PERIODS = [7, 30, 90, 365] as const;
export type AppPeriod = (typeof APP_PERIODS)[number];

type Count = { key: string; value: number };

export type AppAnalytics = {
  days: AppPeriod;
  from: string;
  to: string;
  /** Has the app ever sent anything. */
  hasData: boolean;
  totals: {
    users: number;
    newUsers: number;
    returningUsers: number;
    sessions: number;
    audits: number;
    failed: number;
    emailed: number;
    shared: number;
    pdfs: number;
    showcase: number;
    siteClicks: number;
    avgScore: number | null;
  };
  /** The same totals for the period before, for comparison. */
  previous: { users: number; newUsers: number; audits: number; siteClicks: number };
  active: { today: number; week: number; month: number };
  daily: Array<{ day: string; users: number; newUsers: number; audits: number }>;
  sources: Count[];
  contentTypes: Count[];
  bands: Count[];
  failedBySource: Count[];
  fileTypes: Count[];
  sitePages: Count[];
  siteFrom: Count[];
  showcaseFrom: Count[];
  platforms: Count[];
  versions: Count[];
  countries: Count[];
  languages: Count[];
  /** Sessions by weekday (0 Monday) and by hour, South African time. */
  weekdays: number[];
  hours: number[];
  /** People by how many days they used the app in the period. */
  loyalty: Count[];
  insights: string[];
};

const n = (v: unknown) => Number(v ?? 0) || 0;
const shiftDay = (day: string, by: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);
const counts = (list: Array<{ k: string | null; v: unknown }>): Count[] =>
  list
    .filter((r) => r.k !== null && r.k !== "")
    .map((r) => ({ key: String(r.k), value: n(r.v) }))
    .sort((a, b) => b.value - a.value);

/** Percent change, or null when there is nothing to compare with. */
export function change(now: number, before: number): number | null {
  return before > 0 ? Math.round(((now - before) / before) * 100) : null;
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** A few plain findings worth the owner's attention. */
export function appInsights(a: Omit<AppAnalytics, "insights">): string[] {
  const out: string[] = [];
  const t = a.totals;
  if (!t.users) return out;
  const users = change(t.users, a.previous.users);
  if (users !== null && Math.abs(users) >= 20)
    out.push(
      `${users > 0 ? "More" : "Fewer"} people used the app than in the ${a.days} days before (${users > 0 ? "+" : ""}${users}%).`,
    );
  const urlAudits = a.sources.find((s) => s.key === "url")?.value ?? 0;
  const urlFailed = a.failedBySource.find((s) => s.key === "url")?.value ?? 0;
  if (urlFailed >= 3 && pct(urlFailed, urlAudits + urlFailed) >= 15)
    out.push(
      `${pct(urlFailed, urlAudits + urlFailed)}% of URL checks failed to load the page. Sites that block apps or need a sign in are the usual cause.`,
    );
  const short = a.bands.find((b) => b.key === "too_short")?.value ?? 0;
  if (t.audits >= 10 && pct(short, t.audits) >= 25)
    out.push(
      `${pct(short, t.audits)}% of audits were too short to score. People may be testing with a few lines; the app could say how many words it needs before they run it.`,
    );
  const drafts = t.audits - urlAudits;
  if (t.audits >= 10)
    out.push(
      drafts > urlAudits
        ? `Most audits (${pct(drafts, t.audits)}%) check a draft before it is published, not a live page.`
        : `Most audits (${pct(urlAudits, t.audits)}%) check a live URL rather than a draft.`,
    );
  const top = a.sitePages[0];
  if (top && top.value >= 3)
    out.push(
      `The most opened page on forgexd.studio from the app is ${top.key} (${top.value} opens).`,
    );
  if (t.audits >= 10 && t.siteClicks === 0)
    out.push(
      "Nobody opened the website from the app in this period, so the menu and result links may need a stronger reason to tap.",
    );
  if (t.audits >= 10)
    out.push(
      `${pct(t.emailed + t.shared + t.pdfs, t.audits)}% of audits ended with the report emailed, shared or saved as a PDF.`,
    );
  return out.slice(0, 5);
}

export async function appAnalytics(days: AppPeriod): Promise<AppAnalytics> {
  const { rows, first } = await import("./db.server");
  const to = reportDayHour(new Date()).day;
  const from = shiftDay(to, -(days - 1));
  const prevFrom = shiftDay(from, -days);
  const prevTo = shiftDay(from, -1);
  const range = [from, to];

  const any = await first<{ c: unknown }>("SELECT COUNT(*) AS c FROM app_events LIMIT 1");

  const byName = (a: string, b: string) =>
    rows<{ name: string; c: unknown }>(
      `SELECT name, COUNT(*) AS c FROM app_events WHERE day BETWEEN ? AND ? GROUP BY name`,
      [a, b],
    );
  const people = (a: string, b: string) =>
    first<{ users: unknown; sessions: unknown }>(
      `SELECT COUNT(DISTINCT install_id) AS users, COUNT(DISTINCT session_id) AS sessions
       FROM app_events WHERE day BETWEEN ? AND ?`,
      [a, b],
    );
  const group = (column: string, name: string | null, distinct = false) =>
    rows<{ k: string | null; v: unknown }>(
      `SELECT ${column} AS k, ${distinct ? "COUNT(DISTINCT install_id)" : "COUNT(*)"} AS v
       FROM app_events WHERE day BETWEEN ? AND ? ${name ? "AND name = ?" : ""}
       GROUP BY ${column}`,
      name ? [...range, name] : range,
    );

  const [
    names,
    prevNames,
    now,
    before,
    firstSeen,
    daily,
    active,
    score,
    sources,
    contentTypes,
    bands,
    failedBySource,
    fileTypes,
    sitePages,
    siteFrom,
    showcaseFrom,
    platforms,
    versions,
    zones,
    languages,
    when,
    loyalty,
  ] = await Promise.all([
    byName(from, to),
    byName(prevFrom, prevTo),
    people(from, to),
    people(prevFrom, prevTo),
    rows<{ first: string; c: unknown }>(
      `SELECT DATE_FORMAT(f, '%Y-%m-%d') AS first, COUNT(*) AS c FROM
        (SELECT MIN(day) AS f FROM app_events GROUP BY install_id) t
       WHERE f >= ? GROUP BY f`,
      [prevFrom],
    ),
    rows<{ day: string; users: unknown; audits: unknown }>(
      `SELECT DATE_FORMAT(day, '%Y-%m-%d') AS day, COUNT(DISTINCT install_id) AS users,
         SUM(name = 'audit_run') AS audits
       FROM app_events WHERE day BETWEEN ? AND ? GROUP BY day`,
      range,
    ),
    first<{ today: unknown; week: unknown; month: unknown }>(
      `SELECT COUNT(DISTINCT CASE WHEN day = ? THEN install_id END) AS today,
         COUNT(DISTINCT CASE WHEN day >= ? THEN install_id END) AS week,
         COUNT(DISTINCT install_id) AS month
       FROM app_events WHERE day >= ?`,
      [to, shiftDay(to, -6), shiftDay(to, -29)],
    ),
    first<{ s: unknown }>(
      `SELECT AVG(score) AS s FROM app_events
       WHERE day BETWEEN ? AND ? AND name = 'audit_run' AND score IS NOT NULL`,
      range,
    ),
    group("source", "audit_run"),
    group("content_type", "audit_run"),
    group("band", "audit_run"),
    group("source", "audit_failed"),
    group("file_type", "file_read"),
    group("page", "site_opened"),
    group("origin", "site_opened"),
    group("origin", "showcase_viewed"),
    group("platform", null, true),
    group("app_version", null, true),
    group("tz", null, true),
    group("lang", null, true),
    rows<{ wd: unknown; hour: unknown; c: unknown }>(
      `SELECT WEEKDAY(day) AS wd, hour, COUNT(DISTINCT session_id) AS c
       FROM app_events WHERE day BETWEEN ? AND ? GROUP BY wd, hour`,
      range,
    ),
    rows<{ k: string; v: unknown }>(
      `SELECT CASE WHEN d = 1 THEN '1 day' WHEN d <= 3 THEN '2 to 3 days'
         WHEN d <= 7 THEN '4 to 7 days' ELSE '8 days or more' END AS k, COUNT(*) AS v
       FROM (SELECT install_id, COUNT(DISTINCT day) AS d FROM app_events
             WHERE day BETWEEN ? AND ? GROUP BY install_id) t
       GROUP BY k`,
      range,
    ),
  ]);

  const count = (list: Array<{ name: string; c: unknown }>, name: string) =>
    n(list.find((r) => r.name === name)?.c);
  const newOn = new Map(firstSeen.map((r) => [r.first, n(r.c)]));
  const newIn = (a: string, b: string) =>
    [...newOn].filter(([day]) => day >= a && day <= b).reduce((sum, [, c]) => sum + c, 0);
  const dailyMap = new Map(daily.map((d) => [d.day, d]));

  const weekdays = Array.from({ length: 7 }, () => 0);
  const hours = Array.from({ length: 24 }, () => 0);
  for (const r of when) {
    weekdays[n(r.wd)] = (weekdays[n(r.wd)] ?? 0) + n(r.c);
    hours[n(r.hour)] = (hours[n(r.hour)] ?? 0) + n(r.c);
  }

  const countryMap = new Map<string, number>();
  for (const z of zones) {
    const place = placeForZone(z.k).country;
    countryMap.set(place, (countryMap.get(place) ?? 0) + n(z.v));
  }

  const users = n(now?.users);
  const newUsers = newIn(from, to);
  const avg = score?.s === null || score?.s === undefined ? null : Math.round(n(score.s));
  const LOYALTY = ["1 day", "2 to 3 days", "4 to 7 days", "8 days or more"];

  const result: Omit<AppAnalytics, "insights"> = {
    days,
    from,
    to,
    hasData: n(any?.c) > 0,
    totals: {
      users,
      newUsers,
      returningUsers: Math.max(0, users - newUsers),
      sessions: n(now?.sessions),
      audits: count(names, "audit_run"),
      failed: count(names, "audit_failed"),
      emailed: count(names, "report_emailed"),
      shared: count(names, "fix_list_shared"),
      pdfs: count(names, "pdf_saved"),
      showcase: count(names, "showcase_viewed"),
      siteClicks: count(names, "site_opened"),
      avgScore: avg,
    },
    previous: {
      users: n(before?.users),
      newUsers: newIn(prevFrom, prevTo),
      audits: count(prevNames, "audit_run"),
      siteClicks: count(prevNames, "site_opened"),
    },
    active: { today: n(active?.today), week: n(active?.week), month: n(active?.month) },
    daily: Array.from({ length: days }, (_, i) => {
      const day = shiftDay(from, i);
      const d = dailyMap.get(day);
      return { day, users: n(d?.users), newUsers: newOn.get(day) ?? 0, audits: n(d?.audits) };
    }),
    sources: counts(sources),
    contentTypes: counts(contentTypes),
    bands: counts(bands),
    failedBySource: counts(failedBySource),
    fileTypes: counts(fileTypes),
    sitePages: counts(sitePages),
    siteFrom: counts(siteFrom),
    showcaseFrom: counts(showcaseFrom),
    platforms: counts(platforms),
    versions: counts(versions),
    countries: [...countryMap]
      .map(([key, value]) => ({ key, value }))
      .sort((a, b) => b.value - a.value),
    languages: counts(languages),
    weekdays,
    hours,
    loyalty: LOYALTY.map((key) => ({ key, value: n(loyalty.find((l) => l.k === key)?.v) })),
  };
  return { ...result, insights: appInsights(result) };
}
