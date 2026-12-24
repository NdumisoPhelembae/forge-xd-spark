// Google Analytics 4 for SEO Intelligence (the Analytics tab). Server only.
//
// The user connects Analytics on its own Google screen (analytics.readonly,
// added to the same Google connection as Search Console), picks one GA4
// property per site, and the tool reads, for the last 28 days and the 28
// before: visits from AI assistants by landing page, and organic search
// visits, engaged visits and key events by landing page. Nothing is written
// to Analytics and nothing about individual visitors is read.
//
// Until Google approves the scope, only the owner accounts see the tab, as
// Google asks for unverified scopes. GA4_PUBLIC=1 opens it to paid plans.
import { buildChannelReport, fullMonths, type ChannelReport, type ChannelRow } from "../channels";
import { exec, first, rows } from "./db.server";
import { accessTokenFor, day, GscError } from "./search-console.server";
import { OWNER_EMAILS } from "./billing.server";
import {
  AI_SOURCE_REGEX,
  assistantFor,
  cleanPage,
  summariseAi,
  type AiSummary,
  type Ga4Row,
} from "../ai-referrals";
import type { PlanId } from "../plans";
import type { Visits } from "../visitor-quality";

export { ANALYTICS_SCOPE } from "./google-auth.server";
import { ANALYTICS_SCOPE } from "./google-auth.server";
const ADMIN_API = "https://analyticsadmin.googleapis.com/v1beta";
const DATA_API = "https://analyticsdata.googleapis.com/v1beta";
/** Days per window: the last 28 days against the 28 before. */
export const WINDOW_DAYS = 28;
export const REFRESH_DAYS = 7;
export const MANUAL_REFRESH_HOURS = 24;

export class AnalyticsError extends Error {
  constructor(
    message: string,
    readonly code: "not_connected" | "reconnect" | "no_property" | "failed" = "failed",
  ) {
    super(message);
  }
}

/** Whether this person sees the Analytics tab. */
export function analyticsOpen(email: string, plan: PlanId): boolean {
  if (OWNER_EMAILS.includes(email.trim().toLowerCase())) return true;
  // Every plan can connect Analytics: it is Google's own data and costs no paid data
  // (Free since 4 December 2026). Free leaves out AI visits (AI search is the GEO check only).
  void plan;
  return process.env["GA4_PUBLIC"]?.trim() === "1";
}

/** Whether the account's Google connection includes Analytics. */
export async function analyticsConnected(userId: number): Promise<boolean> {
  const own = await first<{ user_id: number }>(
    "SELECT user_id FROM google_analytics_connections WHERE user_id = ?",
    [userId],
  ).catch(() => null);
  if (own) return true;
  const row = await first<{ scope: string }>(
    "SELECT scope FROM google_connections WHERE user_id = ?",
    [userId],
  );
  return Boolean(row?.scope.split(" ").includes(ANALYTICS_SCOPE));
}

async function call(
  userId: number,
  url: string,
  body: unknown | undefined,
  f: typeof fetch,
): Promise<Record<string, unknown>> {
  let token: string;
  try {
    token = await accessTokenFor(userId, f, "analytics");
  } catch (error) {
    if (error instanceof GscError)
      throw new AnalyticsError("Please connect Google Analytics again.", "reconnect");
    throw error;
  }
  const response = await f(url, {
    method: body ? "POST" : "GET",
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 401)
    throw new AnalyticsError("Please connect Google Analytics again.", "reconnect");
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    console.error("Google Analytics API error:", response.status, text);
    throw googleError(response.status, text, url);
  }
  return (await response.json()) as Record<string, unknown>;
}

/** Turns Google's error body into a message that says what to fix. */
export function googleError(status: number, body: string, url: string): AnalyticsError {
  let reason = "";
  let message = "";
  try {
    const e = (
      JSON.parse(body) as {
        error?: { message?: string; status?: string; details?: Array<{ reason?: string }> };
      }
    ).error;
    reason = e?.details?.find((d) => d.reason)?.reason ?? e?.status ?? "";
    message = e?.message ?? "";
  } catch {
    // Not JSON: fall through to the status.
  }
  const api = url.includes("analyticsadmin")
    ? "Google Analytics Admin API"
    : "Google Analytics Data API";
  if (reason === "SERVICE_DISABLED" || /has not been used|is disabled/i.test(message)) {
    void import("./mail.server").then(({ alert }) =>
      alert("ga4_api_disabled", `${api} is not enabled`, message || reason),
    );
    return new AnalyticsError(
      `Google says the ${api} is not enabled for this app yet. It is being fixed; please try again later.`,
    );
  }
  if (
    reason === "ACCESS_TOKEN_SCOPE_INSUFFICIENT" ||
    /insufficient authentication scopes/i.test(message)
  )
    return new AnalyticsError(
      "Google did not give access to Analytics. Click Connect Google Analytics again and tick the Analytics box.",
      "reconnect",
    );
  if (status === 403)
    return new AnalyticsError(
      "Your Google account does not have access to that Analytics property. Ask its owner to add this Google account as a Viewer.",
      "no_property",
    );
  if (status === 429)
    return new AnalyticsError(
      "Google Analytics is busy for this property. Please try again in an hour.",
    );
  return new AnalyticsError("Google Analytics could not be reached. Please try again later.");
}

/** Records that the connection no longer carries Analytics, so the tab asks to connect again. */
export async function forgetAnalyticsScope(userId: number): Promise<void> {
  await exec("DELETE FROM google_analytics_connections WHERE user_id = ?", [userId]).catch(
    () => undefined,
  );
  const row = await first<{ scope: string }>(
    "SELECT scope FROM google_connections WHERE user_id = ?",
    [userId],
  );
  if (!row) return;
  const scope = row.scope
    .split(" ")
    .filter((x) => x && x !== ANALYTICS_SCOPE)
    .join(" ");
  if (scope.includes("webmasters.readonly"))
    await exec("UPDATE google_connections SET scope = ? WHERE user_id = ?", [scope, userId]);
  else await exec("DELETE FROM google_connections WHERE user_id = ?", [userId]);
}

export type Ga4Property = { property: string; name: string; account: string };

/** GA4 properties the user can read, grouped by account name. */
export async function listGa4Properties(
  userId: number,
  f: typeof fetch = fetch,
): Promise<Ga4Property[]> {
  const out: Ga4Property[] = [];
  let pageToken = "";
  for (let i = 0; i < 10; i++) {
    const data = await call(
      userId,
      `${ADMIN_API}/accountSummaries?pageSize=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`,
      undefined,
      f,
    );
    const accounts = (data["accountSummaries"] ?? []) as Array<{
      displayName?: string;
      propertySummaries?: Array<{ property?: string; displayName?: string }>;
    }>;
    for (const a of accounts)
      for (const p of a.propertySummaries ?? [])
        if (p.property && /^properties\/\d+$/.test(p.property))
          out.push({
            property: p.property,
            name: p.displayName ?? p.property,
            account: a.displayName ?? "",
          });
    pageToken = String(data["nextPageToken"] ?? "");
    if (!pageToken) break;
  }
  return out.sort((a, b) => a.account.localeCompare(b.account) || a.name.localeCompare(b.name));
}

type Site = { id: number; user_id: number; ga4_property: string | null };

async function siteOf(userId: number, siteId: number): Promise<Site> {
  const site = await first<Site>(
    "SELECT id, user_id, ga4_property FROM sites WHERE id = ? AND user_id = ?",
    [siteId, userId],
  );
  if (!site) throw new AnalyticsError("Add a site first.");
  return site;
}

/** Saves the property for a site after checking the user can read it, then pulls the first report. */
export async function chooseGa4Property(
  userId: number,
  siteId: number,
  property: string,
  f: typeof fetch = fetch,
): Promise<void> {
  await siteOf(userId, siteId);
  const found = (await listGa4Properties(userId, f)).find((p) => p.property === property);
  if (!found)
    throw new AnalyticsError("That property is not on your Google account.", "no_property");
  await exec(
    "UPDATE sites SET ga4_property = ?, ga4_name = ?, ga4_checked_at = NULL WHERE id = ?",
    [
      found.property,
      `${found.name}${found.account ? ` (${found.account})` : ""}`.slice(0, 300),
      siteId,
    ],
  );
  await exec("DELETE FROM ga4_reports WHERE site_id = ? AND property <> ?", [siteId, property]);
  await pullReport(userId, siteId, f);
}

/**
 * Stops reading Analytics for every site of the account and deletes what was read.
 * Google cannot take back one permission alone: when the connection holds only
 * Analytics it is revoked; when Search Console shares it, Analytics simply stops
 * being read, and the Google account permissions page removes it fully.
 */
export async function disconnectAnalytics(
  userId: number,
  opts: { revoke?: boolean } = {},
): Promise<void> {
  if (opts.revoke !== false) {
    const own = await first<{
      access_token_enc: string;
      refresh_token_enc: string | null;
      google_email: string | null;
    }>(
      "SELECT access_token_enc, refresh_token_enc, google_email FROM google_analytics_connections WHERE user_id = ?",
      [userId],
    ).catch(() => null);
    if (own) {
      const sc = await first<{ google_email: string | null }>(
        "SELECT google_email FROM google_connections WHERE user_id = ?",
        [userId],
      );
      // Revoking at Google ends every grant from that Google account, so only revoke when
      // Search Console is on another account (or not connected).
      const otherAccount =
        Boolean(sc?.google_email && own.google_email) && sc!.google_email !== own.google_email;
      if (!sc || otherAccount) {
        const { decrypt } = await import("./crypto.server");
        const { revokeToken } = await import("./google-auth.server");
        await revokeToken(decrypt(own.refresh_token_enc ?? own.access_token_enc)).catch(
          () => undefined,
        );
      }
      await exec("DELETE FROM google_analytics_connections WHERE user_id = ?", [userId]);
    }
    const row = await first<{
      scope: string;
      access_token_enc: string;
      refresh_token_enc: string | null;
    }>(
      "SELECT scope, access_token_enc, refresh_token_enc FROM google_connections WHERE user_id = ?",
      [userId],
    );
    if (row && !row.scope.includes("webmasters.readonly")) {
      const { decrypt } = await import("./crypto.server");
      const { revokeToken } = await import("./google-auth.server");
      await revokeToken(decrypt(row.refresh_token_enc ?? row.access_token_enc)).catch(
        () => undefined,
      );
      await exec("DELETE FROM google_connections WHERE user_id = ?", [userId]);
    } else if (row) {
      // Shared with Search Console: count Analytics as not connected, so the tab offers Connect.
      await forgetAnalyticsScope(userId);
    }
  }
  await exec(`DELETE r FROM ga4_reports r JOIN sites s ON s.id = r.site_id WHERE s.user_id = ?`, [
    userId,
  ]);
  await exec(
    "UPDATE sites SET ga4_property = NULL, ga4_name = NULL, ga4_checked_at = NULL WHERE user_id = ?",
    [userId],
  );
}

type ReportRow = {
  dimensionValues?: Array<{ value?: string }>;
  metricValues?: Array<{ value?: string }>;
};

const num = (v: string | undefined) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export type OrganicPage = {
  page: string;
  sessions: number;
  prevSessions: number;
  engaged: number;
  keyEvents: number;
  /** Visits with at least one key event (reports from 2 December 2026). */
  keySessions?: number;
};

export type Ga4Report = {
  start: string;
  end: string;
  ai: AiSummary;
  organic: {
    sessions: number;
    prevSessions: number;
    keyEvents: number;
    /** Visits with at least one key event (reports from 2 December 2026). */
    keySessions?: number;
    /**
     * The last 7 days on their own (reports from 24 December 2026), so a key event
     * clean up shows before the old days leave the 28 day window.
     */
    recent?: { start: string; sessions: number; keySessions: number };
    pages: OrganicPage[];
  };
  /** The property's key event names, so people see what counts as a lead. */
  keyEventNames?: string[];
  /** Key events across the whole property, to tell "none set up" apart from "none from search". */
  propertyKeyEvents: number;
  propertySessions: number;
  /** Leads and revenue by channel over the last 12 full months (reports from 9 December 2026). */
  channels?: ChannelReport;
};

export function windows(now = new Date()) {
  // Yesterday is the latest whole day.
  const end = day(1, now);
  const start = day(WINDOW_DAYS, now);
  const prevEnd = day(WINDOW_DAYS + 1, now);
  const prevStart = day(WINDOW_DAYS * 2, now);
  return { start, end, prevStart, prevEnd };
}

const METRICS = [{ name: "sessions" }, { name: "engagedSessions" }, { name: "keyEvents" }];

/** Reads the three reports for a property. */
export async function readReport(
  userId: number,
  property: string,
  f: typeof fetch = fetch,
  now = new Date(),
): Promise<Ga4Report> {
  const w = windows(now);
  const dateRanges = [
    { startDate: w.start, endDate: w.end, name: "now" },
    { startDate: w.prevStart, endDate: w.prevEnd, name: "before" },
  ];
  const run = (body: unknown) => call(userId, `${DATA_API}/${property}:runReport`, body, f);
  const rangeOf = (r: ReportRow, dims: number) =>
    r.dimensionValues?.[dims]?.value === "before" ? 1 : 0;

  const ai = await run({
    dateRanges,
    dimensions: [{ name: "sessionSource" }, { name: "landingPage" }],
    metrics: METRICS,
    dimensionFilter: {
      filter: {
        fieldName: "sessionSource",
        stringFilter: { matchType: "PARTIAL_REGEXP", value: AI_SOURCE_REGEX, caseSensitive: false },
      },
    },
    limit: 5000,
  });
  const aiRows: Ga4Row[] = ((ai["rows"] ?? []) as ReportRow[]).map((r) => ({
    source: r.dimensionValues?.[0]?.value ?? "",
    page: r.dimensionValues?.[1]?.value ?? "",
    range: rangeOf(r, 2) as 0 | 1,
    sessions: num(r.metricValues?.[0]?.value),
    engaged: num(r.metricValues?.[1]?.value),
    keyEvents: num(r.metricValues?.[2]?.value),
  }));

  const organic = await run({
    dateRanges,
    dimensions: [{ name: "landingPage" }],
    // sessionKeyEventRate: share of visits with any key event, so a key event
    // that fires several times a visit is not counted as several leads.
    metrics: [...METRICS, { name: "sessionKeyEventRate" }],
    dimensionFilter: {
      filter: {
        fieldName: "sessionDefaultChannelGroup",
        stringFilter: { matchType: "EXACT", value: "Organic Search" },
      },
    },
    orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
    limit: 1000,
  });
  const pages = new Map<string, OrganicPage>();
  let sessions = 0;
  let prevSessions = 0;
  let keyEvents = 0;
  let keySessions = 0;
  for (const r of (organic["rows"] ?? []) as ReportRow[]) {
    const page = cleanPage(r.dimensionValues?.[0]?.value ?? "");
    const p = pages.get(page) ?? {
      page,
      sessions: 0,
      prevSessions: 0,
      engaged: 0,
      keyEvents: 0,
      keySessions: 0,
    };
    pages.set(page, p);
    const s = num(r.metricValues?.[0]?.value);
    if (rangeOf(r, 1) === 1) {
      p.prevSessions += s;
      prevSessions += s;
      continue;
    }
    p.sessions += s;
    p.engaged += num(r.metricValues?.[1]?.value);
    p.keyEvents += num(r.metricValues?.[2]?.value);
    const converted = Math.round(s * Math.min(1, num(r.metricValues?.[3]?.value)));
    p.keySessions = (p.keySessions ?? 0) + converted;
    sessions += s;
    keyEvents += num(r.metricValues?.[2]?.value);
    keySessions += converted;
  }

  // The last 7 days alone. A failure here never stops the report.
  const recentStart = day(7, now);
  const recent = await run({
    dateRanges: [{ startDate: recentStart, endDate: w.end }],
    metrics: [{ name: "sessions" }, { name: "sessionKeyEventRate" }],
    dimensionFilter: {
      filter: {
        fieldName: "sessionDefaultChannelGroup",
        stringFilter: { matchType: "EXACT", value: "Organic Search" },
      },
    },
  })
    .then((d) => {
      const row = ((d["rows"] ?? []) as ReportRow[])[0];
      const s = num(row?.metricValues?.[0]?.value);
      return {
        start: recentStart,
        sessions: s,
        keySessions: Math.round(s * Math.min(1, num(row?.metricValues?.[1]?.value))),
      };
    })
    .catch(() => undefined);

  const total = await run({
    dateRanges: [dateRanges[0]],
    metrics: [{ name: "sessions" }, { name: "keyEvents" }],
  });
  const totalRow = ((total["rows"] ?? []) as ReportRow[])[0];
  // Names only; a failure here never stops the report.
  const names = await call(userId, `${ADMIN_API}/${property}/keyEvents?pageSize=200`, undefined, f)
    .then((d) =>
      ((d["keyEvents"] ?? []) as Array<{ eventName?: string }>)
        .map((k) => String(k.eventName ?? ""))
        .filter(Boolean),
    )
    .catch(() => undefined);

  const channels = await readChannels(run, now).catch((error) => {
    console.error("Analytics channels failed:", error);
    return undefined;
  });

  return {
    start: w.start,
    end: w.end,
    ...(channels ? { channels } : {}),
    ai: summariseAi(aiRows),
    ...(names ? { keyEventNames: names } : {}),
    organic: {
      sessions,
      prevSessions,
      keyEvents,
      keySessions,
      ...(recent ? { recent } : {}),
      pages: [...pages.values()]
        .filter((p) => p.sessions || p.prevSessions)
        .sort((a, b) => b.sessions - a.sessions)
        .slice(0, 200),
    },
    propertySessions: num(totalRow?.metricValues?.[0]?.value),
    propertyKeyEvents: num(totalRow?.metricValues?.[1]?.value),
  };
}

/**
 * Leads and revenue by channel and month over the last 12 full months, and
 * Google Ads spend by month when Ads is linked to Analytics.
 */
async function readChannels(
  run: (body: unknown) => Promise<Record<string, unknown>>,
  now: Date,
): Promise<ChannelReport> {
  const months = fullMonths(now.toISOString().slice(0, 10), 12);
  const [y, m] = months.at(-1)!.split("-").map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const dateRanges = [{ startDate: `${months[0]}-01`, endDate: lastDay }];
  const month = (v: string | undefined) =>
    v && v.length === 6 ? `${v.slice(0, 4)}-${v.slice(4)}` : "";
  const data = await run({
    dateRanges,
    dimensions: [
      { name: "yearMonth" },
      { name: "sessionDefaultChannelGroup" },
      { name: "sessionSource" },
    ],
    // Visits with a key event, so a key event firing twice in a visit is one lead.
    metrics: [{ name: "sessions" }, { name: "sessionKeyEventRate" }, { name: "totalRevenue" }],
    limit: 10000,
  });
  const rows: ChannelRow[] = ((data["rows"] ?? []) as ReportRow[]).map((r) => {
    const sessions = num(r.metricValues?.[0]?.value);
    return {
      month: month(r.dimensionValues?.[0]?.value),
      group: r.dimensionValues?.[1]?.value ?? "",
      source: r.dimensionValues?.[2]?.value ?? "",
      sessions,
      leads: Math.round(sessions * Math.min(1, num(r.metricValues?.[1]?.value))),
      revenue: num(r.metricValues?.[2]?.value),
    };
  });
  // Ad spend only exists when Google Ads is linked; without it this report fails, and that is fine.
  const cost = await run({
    dateRanges,
    dimensions: [{ name: "yearMonth" }],
    metrics: [{ name: "advertiserAdCost" }],
  })
    .then((d) => {
      const out: Record<string, number> = {};
      for (const r of (d["rows"] ?? []) as ReportRow[])
        out[month(r.dimensionValues?.[0]?.value)] = num(r.metricValues?.[0]?.value);
      return out;
    })
    .catch(() => null);
  return buildChannelReport(rows, months, cost);
}

/** Pulls and stores a fresh report for a site. */
export async function pullReport(
  userId: number,
  siteId: number,
  f: typeof fetch = fetch,
  now = new Date(),
): Promise<void> {
  const site = await siteOf(userId, siteId);
  if (!site.ga4_property)
    throw new AnalyticsError("Choose an Analytics property first.", "no_property");
  try {
    const report = await readReport(userId, site.ga4_property, f, now);
    await exec(
      "INSERT INTO ga4_reports (site_id, property, end_on, data, fetched_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())",
      [siteId, site.ga4_property, report.end, JSON.stringify(report)],
    );
  } finally {
    // Failed pulls also wait for the next turn, so a broken property is not retried every hour.
    await exec("UPDATE sites SET ga4_checked_at = UTC_TIMESTAMP() WHERE id = ?", [siteId]);
  }
}

/** Updates by hand, once a day. */
export async function updateNow(
  userId: number,
  siteId: number,
  f: typeof fetch = fetch,
): Promise<void> {
  const last = await first<{ fetched_at: Date | string; data: unknown }>(
    "SELECT fetched_at, data FROM ga4_reports WHERE site_id = ? ORDER BY id DESC LIMIT 1",
    [siteId],
  );
  if (
    last &&
    !olderFormat(last.data) &&
    Date.now() - new Date(last.fetched_at).getTime() < MANUAL_REFRESH_HOURS * 3_600_000
  )
    throw new AnalyticsError("Analytics was updated in the last 24 hours. Try again tomorrow.");
  await pullReport(userId, siteId, f);
}

/**
 * Reports pulled before 1 December 2026 have no per assistant visits per page,
 * and before 2 December no visits with a key event, so they need a fresh pull;
 * those may update again the same day.
 */
export function olderFormat(data: unknown): boolean {
  try {
    const report = (typeof data === "string" ? JSON.parse(data) : data) as Ga4Report | null;
    const pages = report?.ai?.pages ?? [];
    if (pages.length > 0 && !pages.some((p) => p.byAssistant)) return true;
    // Before 2 December 2026: no visits with a key event, needed for missed leads.
    if (report && report.organic.sessions > 0 && report.organic.keySessions === undefined)
      return true;
    // Before 9 December 2026: no sales by channel.
    return Boolean(report && report.propertySessions > 0 && !report.channels);
  } catch {
    return false;
  }
}

/** Weekly refresh, a few sites an hour, oldest first. */
export async function refreshDue(batch = 20, f: typeof fetch = fetch): Promise<void> {
  const due = await rows<{ id: number; user_id: number }>(
    `SELECT s.id, s.user_id FROM sites s JOIN google_connections g ON g.user_id = s.user_id
      WHERE s.ga4_property IS NOT NULL
        AND (s.ga4_checked_at IS NULL OR s.ga4_checked_at < UTC_TIMESTAMP() - INTERVAL ? DAY)
      ORDER BY s.ga4_checked_at IS NOT NULL, s.ga4_checked_at LIMIT ?`,
    [REFRESH_DAYS, batch],
  );
  for (const site of due) {
    try {
      await pullReport(site.user_id, site.id, f);
    } catch (error) {
      // Lost access is the user's to fix; the tab says so. Anything else is ours.
      if (error instanceof AnalyticsError && error.code !== "failed") continue;
      const { alert } = await import("./mail.server");
      await alert("ga4_refresh", "Google Analytics refresh failed", error);
    }
  }
  await exec("DELETE FROM ga4_reports WHERE fetched_at < UTC_TIMESTAMP() - INTERVAL 16 MONTH");
}

/** The latest stored report for a site's current property, or null. */
export async function latestReportFor(siteId: number): Promise<Ga4Report | null> {
  const site = await first<{ ga4_property: string | null }>(
    "SELECT ga4_property FROM sites WHERE id = ?",
    [siteId],
  );
  if (!site?.ga4_property) return null;
  const row = await first<{ data: string | Ga4Report }>(
    "SELECT data FROM ga4_reports WHERE site_id = ? AND property = ? ORDER BY id DESC LIMIT 1",
    [siteId, site.ga4_property],
  );
  if (!row) return null;
  try {
    return typeof row.data === "string" ? (JSON.parse(row.data) as Ga4Report) : row.data;
  } catch {
    return null;
  }
}

export type DateRange = { start: string; end: string };

/**
 * Visits from Google search that landed on one page, for each date range
 * (CTR tests: the 28 days before the change and the 28 after).
 */
export async function pageVisits(
  userId: number,
  property: string,
  /** A page path, or null for every page (the whole site's visits from search). */
  path: string | null,
  ranges: DateRange[],
  f: typeof fetch = fetch,
): Promise<Visits[]> {
  const organic = {
    filter: {
      fieldName: "sessionDefaultChannelGroup",
      stringFilter: { matchType: "EXACT", value: "Organic Search" },
    },
  };
  let dimensionFilter: unknown = organic;
  if (path !== null) {
    const trimmed = path.length > 1 ? path.replace(/\/+$/, "") : path;
    const variants = trimmed === "/" ? ["/"] : [trimmed, `${trimmed}/`];
    dimensionFilter = {
      andGroup: {
        expressions: [
          organic,
          { filter: { fieldName: "landingPage", inListFilter: { values: variants } } },
        ],
      },
    };
  }
  const report = await call(
    userId,
    `${DATA_API}/${property}:runReport`,
    {
      dateRanges: ranges.map((r, i) => ({ startDate: r.start, endDate: r.end, name: `r${i}` })),
      // sessionKeyEventRate: visits with a key event, so one lead firing two events counts once.
      metrics: [...METRICS, { name: "sessionKeyEventRate" }],
      dimensionFilter,
    },
    f,
  );
  const out: Visits[] = ranges.map(() => ({
    sessions: 0,
    engaged: 0,
    keyEvents: 0,
    keySessions: 0,
  }));
  for (const r of (report["rows"] ?? []) as ReportRow[]) {
    // With several date ranges and no dimensions, the range name is the only dimension.
    const name = r.dimensionValues?.[r.dimensionValues.length - 1]?.value ?? "r0";
    const v = out[Number(name.slice(1))] ?? out[0]!;
    const sessions = num(r.metricValues?.[0]?.value);
    v.sessions += sessions;
    v.engaged += num(r.metricValues?.[1]?.value);
    v.keyEvents += num(r.metricValues?.[2]?.value);
    v.keySessions =
      (v.keySessions ?? 0) + Math.round(sessions * Math.min(1, num(r.metricValues?.[3]?.value)));
  }
  return out;
}

/** Visits from AI assistants over date ranges, by assistant (Google updates). */
export async function aiVisitsBetween(
  userId: number,
  property: string,
  ranges: DateRange[],
  f: typeof fetch = fetch,
): Promise<Array<Record<string, number>>> {
  const report = await call(
    userId,
    `${DATA_API}/${property}:runReport`,
    {
      dateRanges: ranges.map((r, i) => ({ startDate: r.start, endDate: r.end, name: `r${i}` })),
      dimensions: [{ name: "sessionSource" }],
      metrics: [{ name: "sessions" }],
      dimensionFilter: {
        filter: {
          fieldName: "sessionSource",
          stringFilter: {
            matchType: "PARTIAL_REGEXP",
            value: AI_SOURCE_REGEX,
            caseSensitive: false,
          },
        },
      },
      limit: 1000,
    },
    f,
  );
  const out: Array<Record<string, number>> = ranges.map(() => ({}));
  for (const r of (report["rows"] ?? []) as ReportRow[]) {
    const name = assistantFor(r.dimensionValues?.[0]?.value ?? "");
    if (!name) continue;
    const range = r.dimensionValues?.[r.dimensionValues.length - 1]?.value ?? "r0";
    const bucket = out[Number(range.slice(1))] ?? out[0]!;
    bucket[name] = (bucket[name] ?? 0) + num(r.metricValues?.[0]?.value);
  }
  return out;
}

export type AnalyticsChange = { field: string; on: string };

export type AnalyticsState = {
  open: boolean;
  canConnect: boolean;
  connected: boolean;
  siteUrl: string | null;
  property: { id: string; name: string } | null;
  report: Ga4Report | null;
  fetchedAt: string | null;
  canUpdate: boolean;
  /** Recent page changes by path, from the Changes tab, to line up with AI visits. */
  changes: Record<string, AnalyticsChange>;
  /** The Google account that granted Analytics (it can differ from the sign in and Search Console). */
  googleEmail?: string | null;
};

export async function analyticsState(
  user: { id: number; email: string; plan: PlanId; role: string },
  siteId: number | null,
): Promise<AnalyticsState> {
  const base: AnalyticsState = {
    open: analyticsOpen(user.email, user.plan),
    canConnect: user.role === "owner",
    connected: false,
    siteUrl: null,
    property: null,
    report: null,
    fetchedAt: null,
    canUpdate: false,
    changes: {},
  };
  if (!base.open) return base;
  base.connected = await analyticsConnected(user.id);
  if (base.connected) {
    const { googleEmails } = await import("./accounts.server");
    base.googleEmail = (await googleEmails(user.id).catch(() => null))?.analytics ?? null;
  }
  if (!siteId) return base;
  const site = await first<{ url: string; ga4_property: string | null; ga4_name: string | null }>(
    "SELECT url, ga4_property, ga4_name FROM sites WHERE id = ? AND user_id = ?",
    [siteId, user.id],
  );
  if (!site) return base;
  base.siteUrl = site.url;
  if (!site.ga4_property) return base;
  base.property = { id: site.ga4_property, name: site.ga4_name ?? site.ga4_property };
  const latest = await first<{ data: string | Ga4Report; fetched_at: Date | string }>(
    "SELECT data, fetched_at FROM ga4_reports WHERE site_id = ? AND property = ? ORDER BY id DESC LIMIT 1",
    [siteId, site.ga4_property],
  );
  if (latest) {
    base.report =
      typeof latest.data === "string" ? (JSON.parse(latest.data) as Ga4Report) : latest.data;
    base.fetchedAt = new Date(latest.fetched_at).toISOString();
  }
  base.canUpdate =
    !latest ||
    olderFormat(latest.data) ||
    Date.now() - new Date(latest.fetched_at).getTime() >= MANUAL_REFRESH_HOURS * 3_600_000;
  const changed = await rows<{ url: string; field: string; detected_on: Date | string }>(
    `SELECT url, field, detected_on FROM page_changes
      WHERE site_id = ? AND detected_on >= UTC_DATE() - INTERVAL 90 DAY ORDER BY detected_on DESC`,
    [siteId],
  );
  for (const c of changed) {
    let path: string;
    try {
      path = cleanPage(new URL(c.url).pathname);
    } catch {
      continue;
    }
    // Latest change per page wins (rows are newest first).
    if (!base.changes[path])
      base.changes[path] = {
        field: c.field,
        on: new Date(c.detected_on).toISOString().slice(0, 10),
      };
  }
  return base;
}
