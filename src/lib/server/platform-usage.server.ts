// The admin's SEO Intelligence "Usage" view (Ndumiso, 17 December 2026): who
// uses the platform and how, from user_activity. Laid out like the SEO Audit
// app tab. Days and hours are South African time. No Search Console numbers:
// Google's rules only let people at ForgeXD see a user's Search Console data
// with that user's agreement. Server only.
import { REPORT_OFFSET_HOURS, reportDayHour } from "../app-events";
import { placeForZone } from "../zone-country";
import { DEVICE_NAME, TAB_NAME } from "../activity";

export const USAGE_PERIODS = [7, 30, 90, 365] as const;
export type UsagePeriod = (typeof USAGE_PERIODS)[number];

type Count = { key: string; value: number };

export type PlatformUsage = {
  days: UsagePeriod;
  hasData: boolean;
  totals: { people: number; newAccounts: number; visits: number; actions: number };
  previous: { people: number; newAccounts: number; visits: number; actions: number };
  active: { today: number; week: number; month: number };
  daily: Array<{ day: string; users: number; newUsers: number; visits: number }>;
  /** Tabs by how many people opened them. */
  tabs: Count[];
  actions: Count[];
  devices: Count[];
  browsers: Count[];
  systems: Count[];
  countries: Count[];
  languages: Count[];
  hours: number[];
  weekdays: number[];
  /** People by how many different days they came in the period. */
  loyalty: Count[];
  /** Accounts that signed up in the period, through each step. */
  funnel: Count[];
  /** The most active people in the period. */
  top: Array<{ id: number; email: string; visits: number; lastAt: string }>;
  insights: string[];
  /**
   * Search Console clicks and impressions across all connected sites together,
   * with the period before. Null under 3 sites, so no single account shows.
   */
  traffic: {
    sites: number;
    clicks: number;
    impressions: number;
    prevClicks: number;
    prevImpressions: number;
  } | null;
};

/** Platform totals only show once this many sites have data, so no one account stands out. */
export const MIN_SITES_FOR_TOTALS = 3;

const n = (v: unknown) => Number(v ?? 0) || 0;
const shiftDay = (day: string, by: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);
const counts = (list: Array<{ k: string | null; v: unknown }>): Count[] =>
  list
    .filter((r) => r.k)
    .map((r) => ({ key: String(r.k), value: n(r.v) }))
    .sort((a, b) => b.value - a.value);
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** The activity time, moved to South African time, as SQL. */
const LOCAL = `(a.at + INTERVAL ${REPORT_OFFSET_HOURS} HOUR)`;

export async function platformUsage(days: UsagePeriod): Promise<PlatformUsage> {
  const { rows, first } = await import("./db.server");
  const to = reportDayHour(new Date()).day;
  const from = shiftDay(to, -(days - 1));
  const prevFrom = shiftDay(from, -days);
  const prevTo = shiftDay(from, -1);
  const inRange = `DATE(${LOCAL}) BETWEEN ? AND ?`;
  const range = [from, to];

  const totals = async (a: string, b: string) => {
    const r = await first<{ people: unknown; visits: unknown; actions: unknown }>(
      `SELECT COUNT(DISTINCT a.user_id) AS people,
          SUM(a.kind = 'visit') AS visits, SUM(a.kind = 'action') AS actions
         FROM user_activity a WHERE ${inRange}`,
      [a, b],
    );
    const signups = await first<{ c: unknown }>(
      `SELECT COUNT(*) AS c FROM users WHERE DATE(created_at + INTERVAL ${REPORT_OFFSET_HOURS} HOUR) BETWEEN ? AND ?`,
      [a, b],
    );
    return {
      people: n(r?.people),
      newAccounts: n(signups?.c),
      visits: n(r?.visits),
      actions: n(r?.actions),
    };
  };
  const group = (column: string, kind: string, distinct: boolean) =>
    rows<{ k: string | null; v: unknown }>(
      `SELECT ${column} AS k, ${distinct ? "COUNT(DISTINCT a.user_id)" : "COUNT(*)"} AS v
         FROM user_activity a WHERE ${inRange} AND a.kind = ? GROUP BY ${column}`,
      [...range, kind],
    );

  const [
    any,
    now,
    before,
    active,
    daily,
    tabs,
    actions,
    devices,
    browsers,
    systems,
    zones,
    languages,
    when,
    loyalty,
    funnel,
    top,
  ] = await Promise.all([
    first<{ c: unknown }>("SELECT COUNT(*) AS c FROM user_activity LIMIT 1"),
    totals(from, to),
    totals(prevFrom, prevTo),
    first<{ d: unknown; w: unknown; m: unknown }>(
      `SELECT COUNT(DISTINCT CASE WHEN DATE(${LOCAL}) = ? THEN a.user_id END) AS d,
          COUNT(DISTINCT CASE WHEN DATE(${LOCAL}) > ? THEN a.user_id END) AS w,
          COUNT(DISTINCT a.user_id) AS m
         FROM user_activity a WHERE DATE(${LOCAL}) > ?`,
      [to, shiftDay(to, -7), shiftDay(to, -30)],
    ),
    rows<{ day: Date | string; users: unknown; fresh: unknown; visits: unknown }>(
      `SELECT DATE(${LOCAL}) AS day, COUNT(DISTINCT a.user_id) AS users,
          COUNT(DISTINCT CASE WHEN DATE(u.created_at + INTERVAL ${REPORT_OFFSET_HOURS} HOUR) = DATE(${LOCAL}) THEN a.user_id END) AS fresh,
          SUM(a.kind = 'visit') AS visits
         FROM user_activity a JOIN users u ON u.id = a.user_id
        WHERE ${inRange} GROUP BY DATE(${LOCAL})`,
      range,
    ),
    group("a.name", "tab", true),
    group("a.name", "action", false),
    group("a.device", "visit", false),
    group("a.browser", "visit", false),
    group("a.os", "visit", false),
    group("a.tz", "visit", true),
    group("a.lang", "visit", true),
    rows<{ h: unknown; w: unknown; v: unknown }>(
      `SELECT HOUR(${LOCAL}) AS h, WEEKDAY(${LOCAL}) AS w, COUNT(*) AS v
         FROM user_activity a WHERE ${inRange} AND a.kind = 'visit' GROUP BY h, w`,
      range,
    ),
    rows<{ k: string; v: unknown }>(
      `SELECT CASE WHEN d = 1 THEN 'once' WHEN d <= 3 THEN 'two_three' WHEN d <= 7 THEN 'four_seven' ELSE 'eight_plus' END AS k,
          COUNT(*) AS v
         FROM (SELECT a.user_id, COUNT(DISTINCT DATE(${LOCAL})) AS d
                 FROM user_activity a WHERE ${inRange} GROUP BY a.user_id) t
        GROUP BY k`,
      range,
    ),
    first<Record<string, unknown>>(
      `SELECT COUNT(*) AS signed_up,
          SUM(EXISTS(SELECT 1 FROM sites s WHERE s.user_id = u.id)) AS site_added,
          SUM(EXISTS(SELECT 1 FROM google_connections g WHERE g.user_id = u.id AND g.scope LIKE '%webmasters.readonly%')
              OR EXISTS(SELECT 1 FROM user_activity x WHERE x.user_id = u.id AND x.name = 'gsc_connected')) AS gsc_connected,
          SUM(EXISTS(SELECT 1 FROM gsc_archive_state st JOIN sites s ON s.id = st.site_id
                      WHERE s.user_id = u.id AND st.backfilled_at IS NOT NULL)) AS first_sync,
          SUM(EXISTS(SELECT 1 FROM user_activity x WHERE x.user_id = u.id AND x.kind = 'tab'
                      AND x.at < u.created_at + INTERVAL 7 DAY)) AS used,
          SUM(EXISTS(SELECT 1 FROM subscriptions b WHERE b.user_id = u.id AND b.livemode = 1
                      AND b.status IN ('active', 'trialing', 'past_due'))) AS paid
         FROM users u WHERE DATE(u.created_at + INTERVAL ${REPORT_OFFSET_HOURS} HOUR) BETWEEN ? AND ?`,
      range,
    ),
    rows<{ id: unknown; email: string; visits: unknown; last_at: Date | string }>(
      `SELECT u.id, u.email, SUM(a.kind = 'visit') AS visits, MAX(a.at) AS last_at
         FROM user_activity a JOIN users u ON u.id = a.user_id
        WHERE ${inRange} GROUP BY u.id, u.email ORDER BY visits DESC, last_at DESC LIMIT 10`,
      range,
    ),
  ]);

  const dayMap = new Map(
    daily.map((d) => [
      typeof d.day === "string" ? d.day.slice(0, 10) : new Date(d.day).toISOString().slice(0, 10),
      d,
    ]),
  );
  const dailyList = Array.from({ length: days }, (_, i) => {
    const day = shiftDay(from, i);
    const d = dayMap.get(day);
    return { day, users: n(d?.users), newUsers: n(d?.fresh), visits: n(d?.visits) };
  });

  const hours = Array.from({ length: 24 }, () => 0);
  const weekdays = Array.from({ length: 7 }, () => 0);
  for (const r of when) {
    hours[n(r.h)] = (hours[n(r.h)] ?? 0) + n(r.v);
    weekdays[n(r.w)] = (weekdays[n(r.w)] ?? 0) + n(r.v);
  }

  const countryMap = new Map<string, number>();
  for (const z of zones) {
    const place = placeForZone(z.k).country;
    countryMap.set(place, (countryMap.get(place) ?? 0) + n(z.v));
  }

  const FUNNEL_KEYS = ["signed_up", "site_added", "gsc_connected", "first_sync", "used", "paid"];
  const funnelList = FUNNEL_KEYS.map((key) => ({ key, value: n(funnel?.[key]) }));
  const LOYALTY = ["once", "two_three", "four_seven", "eight_plus"];

  const t = await first<{ sites: unknown; c: unknown; i: unknown; pc: unknown; pi: unknown }>(
    `SELECT COUNT(DISTINCT CASE WHEN d.day BETWEEN ? AND ? THEN d.site_id END) AS sites,
        SUM(CASE WHEN d.day BETWEEN ? AND ? THEN d.clicks END) AS c,
        SUM(CASE WHEN d.day BETWEEN ? AND ? THEN d.impressions END) AS i,
        SUM(CASE WHEN d.day BETWEEN ? AND ? THEN d.clicks END) AS pc,
        SUM(CASE WHEN d.day BETWEEN ? AND ? THEN d.impressions END) AS pi
       FROM gsc_daily d WHERE d.day BETWEEN ? AND ?`,
    [from, to, from, to, from, to, prevFrom, prevTo, prevFrom, prevTo, prevFrom, to],
  );
  const traffic =
    n(t?.sites) >= MIN_SITES_FOR_TOTALS
      ? {
          sites: n(t?.sites),
          clicks: n(t?.c),
          impressions: n(t?.i),
          prevClicks: n(t?.pc),
          prevImpressions: n(t?.pi),
        }
      : null;

  const report: PlatformUsage = {
    traffic,
    days,
    hasData: n(any?.c) > 0,
    totals: now,
    previous: before,
    active: { today: n(active?.d), week: n(active?.w), month: n(active?.m) },
    daily: dailyList,
    tabs: counts(tabs),
    actions: counts(actions),
    devices: counts(devices),
    browsers: counts(browsers),
    systems: counts(systems),
    countries: [...countryMap.entries()]
      .map(([key, value]) => ({ key, value }))
      .sort((a, b) => b.value - a.value),
    languages: counts(languages),
    hours,
    weekdays,
    loyalty: LOYALTY.map((key) => ({ key, value: n(loyalty.find((l) => l.k === key)?.v) })),
    funnel: funnelList,
    top: top.map((t) => ({
      id: n(t.id),
      email: t.email,
      visits: n(t.visits),
      lastAt: new Date(t.last_at).toISOString(),
    })),
    insights: [],
  };
  report.insights = insightsFor(report);
  return report;
}

/** A few plain findings worth a look. */
export function insightsFor(r: PlatformUsage): string[] {
  const out: string[] = [];
  const [signed, site, gsc, sync, used, paid] = r.funnel.map((f) => f.value);
  if ((signed ?? 0) >= 3) {
    const noSite = (signed ?? 0) - (site ?? 0);
    if (noSite > 0)
      out.push(
        `${noSite} of ${signed} new accounts (${pct(noSite, signed ?? 0)}%) never added a site. The first step may need to be clearer.`,
      );
    const noGsc = (site ?? 0) - (gsc ?? 0);
    if (noGsc > 0)
      out.push(
        `${noGsc} accounts added a site but did not connect Search Console, so most tools stay empty for them.`,
      );
    if ((sync ?? 0) > 0 && (used ?? 0) < (sync ?? 0))
      out.push(
        `${(sync ?? 0) - (used ?? 0)} accounts got their data but did not open a tool in their first week.`,
      );
    if ((paid ?? 0) > 0) out.push(`${paid} of ${signed} new accounts are paying.`);
  }
  const phones = r.devices.find((d) => d.key === "mobile")?.value ?? 0;
  const visits = r.devices.reduce((s, d) => s + d.value, 0);
  if (visits >= 20 && pct(phones, visits) >= 30)
    out.push(
      `${pct(phones, visits)}% of visits are on a ${DEVICE_NAME["mobile"]!.toLowerCase()}. Check the busiest tools on a small screen.`,
    );
  const top = r.tabs[0];
  if (top && r.totals.people >= 5)
    out.push(
      `${TAB_NAME[top.key] ?? top.key} is the most opened tool: ${top.value} of ${r.totals.people} people used it.`,
    );
  if (r.totals.people >= 5 && r.previous.people > 0) {
    const change = pct(r.totals.people - r.previous.people, r.previous.people);
    if (Math.abs(change) >= 20)
      out.push(
        `${change > 0 ? "Up" : "Down"} ${Math.abs(change)}% on active people compared with the period before.`,
      );
  }
  return out.slice(0, 5);
}
