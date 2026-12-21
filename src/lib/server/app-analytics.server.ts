// The admin's "SEO Audit app" tab (14 December 2026): what people do in the
// ForgeXD SEO Audit phone app, from the anonymous counts in app_events. Laid
// out like the GhostTraders tools analytics tab. Since 16 December 2026 it also
// shows how fast pages load and check, why audits fail, and crash and error
// reports from app_crashes. Since 21 December 2026 it adds the activation
// funnel, audits per person, Day 7 and Day 30 return rates, crash free
// sessions, crashes by phone system, median and P95 speed, Run again taps and
// emailed report opens, all from data already stored. Server only.
import { reportDayHour } from "../app-events";
import { placeForZone } from "../zone-country";

export const APP_PERIODS = [7, 30, 90, 365] as const;
export type AppPeriod = (typeof APP_PERIODS)[number];

type Count = { key: string; value: number };

/** One kind of crash or error, grouped across phones. */
export type CrashGroup = {
  fingerprint: string;
  kind: string;
  name: string;
  message: string;
  screen: string | null;
  stack: string;
  count: number;
  people: number;
  lastSeen: string;
  versions: string[];
};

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
    runAgain: number;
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
  /** How long pages took to load and to check, for URL audits. */
  speed: {
    audits: number;
    avgFetchMs: number | null;
    avgAuditMs: number | null;
    p50FetchMs: number | null;
    p95FetchMs: number | null;
    p50AuditMs: number | null;
    p95AuditMs: number | null;
    slow: number;
  };
  failReasons: Count[];
  crashes: {
    crashes: number;
    errors: number;
    people: number;
    /** Visits in the period, and how many of them ended in a crash. */
    sessions: number;
    crashedSessions: number;
    /** Share of visits with no crash, 0 to 100 with one decimal; null with no visits. */
    crashFreeSessions: number | null;
    /** Crash and error reports by phone system and version, such as "Android 14". */
    bySystem: Count[];
    groups: CrashGroup[];
  };
  /** Unique installs at each step, in this period. */
  funnel: Funnel;
  /** Installs by how many audits they ran in the period. */
  auditsPerPerson: { buckets: Count[]; average: number | null; median: number | null };
  /** Day 7 and Day 30 return rates (see `retention`). */
  retention: { day7: Retention; day30: Retention };
  /** Reports emailed from the app in this period and how often they were opened. */
  emailedReports: { sent: number; opened: number; views: number };
  insights: string[];
};

export type Funnel = {
  opened: number;
  audited: number;
  engaged: number;
  tappedThrough: number;
};

/** Of `people` first seen in the cohort window, how many came back N or more days later. */
export type Retention = { people: number; returned: number; rate: number | null };

/** One install's counts in the period, for the funnel and audits per person. */
export type InstallCounts = { audits: number; exports: number; tapped: number };

/** Buckets for audits per person, in order. */
export const AUDIT_BUCKETS = ["0", "1", "2 to 4", "5 to 14", "15 or more"] as const;

/** Most timed audits read for the median and P95. */
const MAX_TIMINGS = 50_000;

/** "Android 14" from the stored platform and system version. */
export function systemName(platform: string | null, os: string | null): string {
  const name =
    platform === "ios" ? "iPhone" : platform === "web" ? "Web" : platform ? "Android" : "Unknown";
  return os ? `${name} ${os}` : `${name}, version unknown`;
}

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

/**
 * The value below which `p` percent of the list falls (nearest rank), or null
 * for an empty list. MySQL has no median, so speed percentiles are worked out
 * here.
 */
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((Math.min(100, Math.max(0, p)) / 100) * sorted.length);
  return sorted[Math.max(0, rank - 1)]!;
}

/** The activation funnel from each install's counts in the period. */
export function funnelOf(installs: InstallCounts[]): Funnel {
  return {
    opened: installs.length,
    audited: installs.filter((i) => i.audits > 0).length,
    engaged: installs.filter((i) => i.audits >= 2 || i.exports > 0).length,
    tappedThrough: installs.filter((i) => i.tapped > 0).length,
  };
}

/** Installs by audits run, with the average and median per install that used the app. */
export function auditsPerPersonOf(installs: InstallCounts[]): AppAnalytics["auditsPerPerson"] {
  const bucket = (a: number) =>
    a === 0 ? "0" : a === 1 ? "1" : a <= 4 ? "2 to 4" : a <= 14 ? "5 to 14" : "15 or more";
  const tally = new Map<string, number>();
  for (const i of installs) tally.set(bucket(i.audits), (tally.get(bucket(i.audits)) ?? 0) + 1);
  const audits = installs.map((i) => i.audits);
  return {
    buckets: AUDIT_BUCKETS.map((key) => ({ key, value: tally.get(key) ?? 0 })),
    average: audits.length
      ? Math.round((audits.reduce((sum, a) => sum + a, 0) / audits.length) * 10) / 10
      : null,
    median: percentile(audits, 50),
  };
}

/** A return rate with its counts; null rate when nobody is old enough yet. */
export function retentionOf(people: number, returned: number): Retention {
  return {
    people,
    returned,
    rate: people > 0 ? Math.round((returned / people) * 100) : null,
  };
}

/** Share of visits with no crash, one decimal, or null with no visits. */
export function crashFree(sessions: number, crashed: number): number | null {
  if (sessions <= 0) return null;
  return Math.round(Math.max(0, 1 - crashed / sessions) * 1000) / 10;
}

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
  const f = a.funnel;
  if (f.opened >= 10 && pct(f.audited, f.opened) < 60)
    out.push(
      `Only ${pct(f.audited, f.opened)}% of people who opened the app ran an audit. The first screen may need to make the next step clearer.`,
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
  const free = a.crashes.crashFreeSessions;
  if (free !== null && free < 99 && a.crashes.sessions >= 20)
    out.push(
      `${free}% of visits were crash free. Most apps aim for 99% or more, so the crashes below are worth fixing first.`,
    );
  if (a.crashes.crashes)
    out.unshift(
      `The app closed unexpectedly ${a.crashes.crashes} time${a.crashes.crashes === 1 ? "" : "s"}. See Crashes and errors below.`,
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
  // Installs first seen in a window as long as the period, ending N days ago, so
  // every one of them has had N days to come back.
  const cohort = (n: number) => [shiftDay(to, -(n + days - 1)), shiftDay(to, -n)];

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
    sitePages,
    siteFrom,
    showcaseFrom,
    platforms,
    versions,
    zones,
    languages,
    when,
    loyalty,
    speed,
    failReasons,
    crashKinds,
    crashPeople,
    crashGroups,
    crashSamples,
    timings,
    perInstall,
    cohorts,
    visits,
    crashedVisits,
    crashSystems,
    reports,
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
    first<{ a: unknown; f: unknown; c: unknown; slow: unknown }>(
      `SELECT COUNT(*) AS a, AVG(fetch_ms) AS f, AVG(audit_ms) AS c, SUM(fetch_ms > 5000) AS slow
       FROM app_events WHERE day BETWEEN ? AND ? AND name = 'audit_run' AND fetch_ms IS NOT NULL`,
      range,
    ),
    group("reason", "audit_failed"),
    rows<{ kind: string; c: unknown }>(
      `SELECT kind, COUNT(*) AS c FROM app_crashes WHERE day BETWEEN ? AND ? GROUP BY kind`,
      range,
    ),
    first<{ p: unknown }>(
      `SELECT COUNT(DISTINCT install_id) AS p FROM app_crashes WHERE day BETWEEN ? AND ?`,
      range,
    ),
    rows<{ fingerprint: string; c: unknown; p: unknown; last: string; v: string | null }>(
      `SELECT fingerprint, COUNT(*) AS c, COUNT(DISTINCT install_id) AS p,
         DATE_FORMAT(MAX(created_at), '%Y-%m-%d %H:%i') AS last,
         GROUP_CONCAT(DISTINCT app_version ORDER BY app_version SEPARATOR ',') AS v
       FROM app_crashes WHERE day BETWEEN ? AND ?
       GROUP BY fingerprint ORDER BY c DESC LIMIT 10`,
      range,
    ),
    rows<{
      fingerprint: string;
      kind: string;
      screen: string | null;
      error_name: string;
      message: string;
      stack: string;
    }>(
      `SELECT fingerprint, kind, screen, error_name, message, stack FROM app_crashes
       WHERE id IN (SELECT MAX(id) FROM app_crashes WHERE day BETWEEN ? AND ? GROUP BY fingerprint)`,
      range,
    ),
    // Each timed audit, newest first, for the median and P95 (capped so a busy
    // year stays quick).
    rows<{ f: unknown; c: unknown }>(
      `SELECT fetch_ms AS f, audit_ms AS c FROM app_events
       WHERE day BETWEEN ? AND ? AND name = 'audit_run' AND fetch_ms IS NOT NULL
       ORDER BY id DESC LIMIT ${MAX_TIMINGS}`,
      range,
    ),
    // Counts per install, without the install id, for the funnel and audits per person.
    rows<{ a: unknown; x: unknown; s: unknown }>(
      `SELECT SUM(name = 'audit_run') AS a,
         SUM(name IN ('report_emailed', 'fix_list_shared', 'pdf_saved')) AS x,
         SUM(name IN ('site_opened', 'showcase_viewed')) AS s
       FROM app_events WHERE day BETWEEN ? AND ? GROUP BY install_id`,
      range,
    ),
    // Each install's first and last day ever, for the Day 7 and Day 30 return rates.
    first<{ c7: unknown; r7: unknown; c30: unknown; r30: unknown }>(
      `SELECT SUM(f BETWEEN ? AND ?) AS c7,
         SUM(f BETWEEN ? AND ? AND l >= f + INTERVAL 7 DAY) AS r7,
         SUM(f BETWEEN ? AND ?) AS c30,
         SUM(f BETWEEN ? AND ? AND l >= f + INTERVAL 30 DAY) AS r30
       FROM (SELECT MIN(day) AS f, MAX(day) AS l FROM app_events GROUP BY install_id) t`,
      [...cohort(7), ...cohort(7), ...cohort(30), ...cohort(30)],
    ),
    // Visits seen by either table, since a crash can come before any count is sent.
    first<{ v: unknown }>(
      `SELECT COUNT(*) AS v FROM (
         SELECT session_id FROM app_events WHERE day BETWEEN ? AND ?
         UNION SELECT session_id FROM app_crashes WHERE day BETWEEN ? AND ?) t`,
      [...range, ...range],
    ),
    first<{ v: unknown }>(
      `SELECT COUNT(DISTINCT session_id) AS v FROM app_crashes
       WHERE day BETWEEN ? AND ? AND kind = 'crash'`,
      range,
    ),
    rows<{ p: string | null; o: string | null; v: unknown }>(
      `SELECT platform AS p, os_version AS o, COUNT(*) AS v FROM app_crashes
       WHERE day BETWEEN ? AND ? GROUP BY platform, os_version`,
      range,
    ),
    // Reports emailed from the app; free_audit_reports.created_at is UTC.
    first<{ sent: unknown; opened: unknown; views: unknown }>(
      `SELECT COUNT(*) AS sent, SUM(views > 0) AS opened, SUM(views) AS views
       FROM free_audit_reports
       WHERE source = 'app' AND created_at >= ? AND created_at < ? + INTERVAL 1 DAY`,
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
  const fetchTimes = timings.map((r) => n(r.f));
  const auditTimes = timings.filter((r) => r.c !== null && r.c !== undefined).map((r) => n(r.c));
  const installs: InstallCounts[] = perInstall.map((r) => ({
    audits: n(r.a),
    exports: n(r.x),
    tapped: n(r.s),
  }));
  const systemMap = new Map<string, number>();
  for (const r of crashSystems) {
    const key = systemName(r.p, r.o);
    systemMap.set(key, (systemMap.get(key) ?? 0) + n(r.v));
  }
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
      runAgain: count(names, "run_again"),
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
    speed: {
      audits: n(speed?.a),
      avgFetchMs: n(speed?.a) ? Math.round(n(speed?.f)) : null,
      avgAuditMs: n(speed?.a) ? Math.round(n(speed?.c)) : null,
      p50FetchMs: percentile(fetchTimes, 50),
      p95FetchMs: percentile(fetchTimes, 95),
      p50AuditMs: percentile(auditTimes, 50),
      p95AuditMs: percentile(auditTimes, 95),
      slow: n(speed?.slow),
    },
    failReasons: counts(failReasons),
    crashes: {
      crashes: n(crashKinds.find((k) => k.kind === "crash")?.c),
      errors: n(crashKinds.find((k) => k.kind === "error")?.c),
      people: n(crashPeople?.p),
      sessions: n(visits?.v),
      crashedSessions: n(crashedVisits?.v),
      crashFreeSessions: crashFree(n(visits?.v), n(crashedVisits?.v)),
      bySystem: [...systemMap]
        .map(([key, value]) => ({ key, value }))
        .sort((a, b) => b.value - a.value),
      groups: crashGroups.map((g) => {
        const sample = crashSamples.find((x) => x.fingerprint === g.fingerprint);
        return {
          fingerprint: g.fingerprint,
          kind: sample?.kind ?? "error",
          name: sample?.error_name ?? "Error",
          message: sample?.message ?? "",
          screen: sample?.screen ?? null,
          stack: sample?.stack ?? "",
          count: n(g.c),
          people: n(g.p),
          lastSeen: String(g.last ?? ""),
          versions: (g.v ?? "").split(",").filter(Boolean),
        };
      }),
    },
    funnel: funnelOf(installs),
    auditsPerPerson: auditsPerPersonOf(installs),
    retention: {
      day7: retentionOf(n(cohorts?.c7), n(cohorts?.r7)),
      day30: retentionOf(n(cohorts?.c30), n(cohorts?.r30)),
    },
    emailedReports: {
      sent: n(reports?.sent),
      opened: n(reports?.opened),
      views: n(reports?.views),
    },
  };
  return { ...result, insights: appInsights(result) };
}
