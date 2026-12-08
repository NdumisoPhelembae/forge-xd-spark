// Bing Webmaster Tools (8 December 2026): the owner connects once with Bing's
// own sign in (read only), each ForgeXD site is matched to its verified Bing
// site, and Bing's clicks by day and searches and pages by week are kept apart
// from Google's, so the two engines are compared but never mixed. Disconnecting
// removes the connection and the stored Bing data. Server only.
import { createHash } from "node:crypto";
import { exec, first, rows } from "./db.server";
import { decrypt, encrypt, randomToken } from "./crypto.server";
import {
  CRAWL_ORDER,
  compareEngines,
  crawlKind,
  missingOnBing,
  type CrawlIssue,
  type EngineRow,
  type Split,
} from "../engines";

export const BING_CALLBACK_PATH = "/app/auth/bing/callback";
export const BING_STATE_COOKIE = "fx_bing_state";
const AUTHORIZE = "https://www.bing.com/webmasters/oauth/authorize";
const TOKEN = "https://www.bing.com/webmasters/oauth/token";
const API = "https://ssl.bing.com/webmaster/api.svc/json";
/** Read only by default; submitting pages needs the owner's separate permission. */
const READ = "webmaster.read";
const MANAGE = "webmaster.manage";

export class BingError extends Error {}

export function bingConfigured(): boolean {
  return Boolean(
    process.env["BING_CLIENT_ID"]?.trim() && process.env["BING_CLIENT_SECRET"]?.trim(),
  );
}

const appUrl = () => (process.env["APP_URL"] ?? "https://forgexd.studio").replace(/\/+$/, "");

export function bingAuthorizationUrl(submit = false): { url: string; state: string } {
  // The state says which permission was asked for, so the callback can record it.
  const state = `${submit ? "m" : "r"}.${randomToken(24)}`;
  const params = new URLSearchParams({
    response_type: "code",
    client_id: process.env["BING_CLIENT_ID"]?.trim() ?? "",
    redirect_uri: `${appUrl()}${BING_CALLBACK_PATH}`,
    scope: submit ? MANAGE : READ,
    state,
  });
  return { url: `${AUTHORIZE}?${params}`, state };
}

export function bingStateCookie(state: string): string {
  return `${BING_STATE_COOKIE}=${state}; Path=/app/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=600`;
}

export function clearBingStateCookie(): string {
  return `${BING_STATE_COOKIE}=; Path=/app/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

type Tokens = { access_token: string; refresh_token?: string; expires_in?: number };

async function tokenRequest(
  body: Record<string, string>,
  f: typeof fetch,
): Promise<Tokens | "revoked"> {
  const response = await f(TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env["BING_CLIENT_ID"]?.trim() ?? "",
      client_secret: process.env["BING_CLIENT_SECRET"]?.trim() ?? "",
      ...body,
    }),
  });
  if (
    (response.status === 400 || response.status === 401) &&
    body["grant_type"] === "refresh_token"
  )
    return "revoked";
  if (!response.ok) throw new BingError(`Bing token request failed (${response.status}).`);
  const data = (await response.json()) as Tokens;
  if (!data.access_token) throw new BingError("Bing returned no access token.");
  return data;
}

/** Saves the owner's connection after Bing's consent screen. */
export async function connectBing(
  userId: number,
  code: string,
  f: typeof fetch = fetch,
  canSubmit = false,
): Promise<void> {
  const t = await tokenRequest(
    { code, grant_type: "authorization_code", redirect_uri: `${appUrl()}${BING_CALLBACK_PATH}` },
    f,
  );
  if (t === "revoked") throw new BingError("Bing refused the sign in.");
  await exec(
    `INSERT INTO bing_connections (user_id, access_token_enc, refresh_token_enc, expires_at, error, created_at, can_submit)
     VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? SECOND, NULL, UTC_TIMESTAMP(), ?)
     ON DUPLICATE KEY UPDATE access_token_enc = VALUES(access_token_enc),
       refresh_token_enc = COALESCE(VALUES(refresh_token_enc), refresh_token_enc),
       expires_at = VALUES(expires_at), error = NULL, can_submit = VALUES(can_submit)`,
    [
      userId,
      encrypt(t.access_token),
      t.refresh_token ? encrypt(t.refresh_token) : null,
      Math.max(60, (t.expires_in ?? 3600) - 60),
      canSubmit ? 1 : 0,
    ],
  );
}

/** A working access token for the owner, refreshed when it has expired. */
async function accessToken(userId: number, f: typeof fetch): Promise<string | null> {
  const c = await first<{
    access_token_enc: string;
    refresh_token_enc: string | null;
    fresh: number;
  }>(
    "SELECT access_token_enc, refresh_token_enc, expires_at > UTC_TIMESTAMP() AS fresh FROM bing_connections WHERE user_id = ?",
    [userId],
  );
  if (!c) return null;
  if (Number(c.fresh)) return decrypt(c.access_token_enc);
  if (!c.refresh_token_enc) return null;
  const t = await tokenRequest(
    { grant_type: "refresh_token", refresh_token: decrypt(c.refresh_token_enc) },
    f,
  );
  if (t === "revoked") {
    await exec("UPDATE bing_connections SET error = ? WHERE user_id = ?", [
      "Bing access was removed. Connect Bing again.",
      userId,
    ]);
    return null;
  }
  await exec(
    `UPDATE bing_connections SET access_token_enc = ?, expires_at = UTC_TIMESTAMP() + INTERVAL ? SECOND,
       refresh_token_enc = COALESCE(?, refresh_token_enc), error = NULL WHERE user_id = ?`,
    [
      encrypt(t.access_token),
      Math.max(60, (t.expires_in ?? 3600) - 60),
      t.refresh_token ? encrypt(t.refresh_token) : null,
      userId,
    ],
  );
  return t.access_token;
}

async function api<T>(
  userId: number,
  method: string,
  params: Record<string, string>,
  f: typeof fetch,
  body?: unknown,
): Promise<T> {
  const token = await accessToken(userId, f);
  if (!token) throw new BingError("Bing is not connected.");
  const response = await f(
    body === undefined ? `${API}/${method}?${new URLSearchParams(params)}` : `${API}/${method}`,
    body === undefined
      ? { headers: { authorization: `Bearer ${token}` } }
      : {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  if (!response.ok) throw new BingError(`Bing ${method} failed (${response.status}).`);
  return ((await response.json()) as { d: T }).d;
}

/** "/Date(1399014000000-0700)/" as a calendar day in the site's own time. */
export function bingDay(value: string): string | null {
  const m = /\/Date\((-?\d+)([+-]\d{4})?\)\//.exec(value);
  if (!m) return null;
  let ms = Number(m[1]);
  if (m[2]) {
    const sign = m[2].startsWith("-") ? -1 : 1;
    ms += sign * (Number(m[2].slice(1, 3)) * 60 + Number(m[2].slice(3, 5))) * 60_000;
  }
  return new Date(ms).toISOString().slice(0, 10);
}

const hostOf = (url: string) =>
  url
    .toLowerCase()
    .replace(/^sc-domain:/, "")
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#:]/)[0] ?? "";

/** The verified Bing site for a ForgeXD site address, preferring https and the same www form. */
export function matchBingSite(
  siteUrl: string,
  bing: Array<{ Url: string; IsVerified?: boolean }>,
): string | null {
  const host = hostOf(siteUrl);
  const same = bing.filter((b) => b.IsVerified !== false && hostOf(b.Url) === host);
  if (!same.length) return null;
  const wantWww = /\/\/www\./i.test(siteUrl);
  const score = (u: string) =>
    (u.startsWith("https://") ? 2 : 0) + (/\/\/www\./i.test(u) === wantWww ? 1 : 0);
  return same.sort((a, b) => score(b.Url) - score(a.Url))[0]!.Url;
}

/** Matches every site the owner has to a verified Bing site. Returns how many matched. */
export async function matchSites(userId: number, f: typeof fetch = fetch): Promise<number> {
  const bing = await api<Array<{ Url: string; IsVerified?: boolean }>>(
    userId,
    "GetUserSites",
    {},
    f,
  );
  const sites = await rows<{ id: number; url: string }>(
    "SELECT id, url FROM sites WHERE user_id = ?",
    [userId],
  );
  let matched = 0;
  for (const s of sites) {
    const hit = matchBingSite(s.url, bing ?? []);
    await exec("UPDATE sites SET bing_site = ? WHERE id = ?", [hit, s.id]);
    if (hit) matched += 1;
  }
  return matched;
}

type Stat = {
  Query: string;
  Date: string;
  Clicks: number;
  Impressions: number;
  AvgImpressionPosition: number;
};

const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");

async function insertBatches(sql: string, values: unknown[][], update: string): Promise<void> {
  for (let i = 0; i < values.length; i += 500) {
    const part = values.slice(i, i + 500);
    await exec(
      `${sql} VALUES ${part.map((v) => `(${v.map(() => "?").join(",")})`).join(",")} ON DUPLICATE KEY UPDATE ${update}`,
      part.flat(),
    );
  }
}

/** Reads Bing's clicks by day, and searches and pages by week, for one site. */
export async function syncSite(siteId: number, f: typeof fetch = fetch): Promise<void> {
  const site = await first<{ user_id: number; bing_site: string | null }>(
    "SELECT user_id, bing_site FROM sites WHERE id = ?",
    [siteId],
  );
  if (!site?.bing_site) return;
  const userId = Number(site.user_id);
  const params = { siteUrl: site.bing_site };
  const traffic = await api<Array<{ Date: string; Clicks: number; Impressions: number }>>(
    userId,
    "GetRankAndTrafficStats",
    params,
    f,
  );
  const days = (traffic ?? [])
    .map((t) => [
      siteId,
      bingDay(t.Date),
      Math.round(t.Clicks ?? 0),
      Math.round(t.Impressions ?? 0),
    ])
    .filter((v) => v[1]);
  if (days.length)
    await insertBatches(
      "INSERT INTO bing_daily (site_id, day, clicks, impressions)",
      days,
      "clicks = VALUES(clicks), impressions = VALUES(impressions)",
    );
  for (const [method, dim] of [
    ["GetQueryStats", "query"],
    ["GetPageStats", "page"],
  ] as const) {
    const list = await api<Stat[]>(userId, method, params, f);
    // Bing gives weekly buckets; the same search can repeat within a bucket, so add them up.
    const merged = new Map<
      string,
      { week: string; item: string; c: number; i: number; p: number }
    >();
    for (const r of list ?? []) {
      const week = bingDay(r.Date);
      const item = String(r.Query ?? "").slice(0, 2048);
      if (!week || !item) continue;
      const key = `${week}|${item}`;
      const m = merged.get(key) ?? { week, item, c: 0, i: 0, p: 0 };
      m.c += r.Clicks ?? 0;
      m.i += r.Impressions ?? 0;
      m.p += (r.AvgImpressionPosition ?? 0) * (r.Impressions ?? 0);
      merged.set(key, m);
    }
    const values = [...merged.values()].map((m) => [
      siteId,
      m.week,
      dim,
      sha1(m.item),
      m.item,
      Math.round(m.c),
      Math.round(m.i),
      m.i ? m.p / m.i : 0,
    ]);
    if (values.length)
      await insertBatches(
        "INSERT INTO bing_weekly_rows (site_id, week, dim, item_hash, item, clicks, impressions, position)",
        values,
        "clicks = VALUES(clicks), impressions = VALUES(impressions), position = VALUES(position)",
      );
  }
  await syncCrawl(siteId, userId, site.bing_site, f).catch((error) =>
    console.error("Bing crawl read failed for site", siteId, error),
  );
  await exec("UPDATE sites SET bing_synced_at = UTC_TIMESTAMP() WHERE id = ?", [siteId]);
}

type CrawlStatsRow = {
  Date: string;
  CrawledPages?: number;
  CrawlErrors?: number;
  InIndex?: number;
  Code4xx?: number;
  Code5xx?: number;
  BlockedByRobotsTxt?: number;
};

/** Bing's latest crawl figures and the addresses its crawler had trouble with. */
async function syncCrawl(siteId: number, userId: number, bingSite: string, f: typeof fetch) {
  const params = { siteUrl: bingSite };
  const stats = await api<CrawlStatsRow[]>(userId, "GetCrawlStats", params, f);
  const latest = [...(stats ?? [])]
    .map((r) => ({ ...r, day: bingDay(r.Date) }))
    .filter((r) => r.day)
    .sort((a, b) => (a.day! < b.day! ? 1 : -1))[0];
  const raw = await api<
    Array<{ Url: string; HttpCode?: number; Issues?: number; InLinks?: number }>
  >(userId, "GetCrawlIssues", params, f);
  const issues: CrawlIssue[] = [];
  for (const r of raw ?? []) {
    const kind = crawlKind(Number(r.HttpCode ?? 0), Number(r.Issues ?? 0));
    if (kind && r.Url)
      issues.push({
        url: r.Url,
        httpCode: Number(r.HttpCode ?? 0),
        inLinks: Number(r.InLinks ?? 0),
        kind,
      });
  }
  issues.sort(
    (a, b) => CRAWL_ORDER.indexOf(a.kind) - CRAWL_ORDER.indexOf(b.kind) || b.inLinks - a.inLinks,
  );
  await exec(
    `INSERT INTO bing_crawl (site_id, stats, issues, fetched_at) VALUES (?, ?, ?, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE stats = VALUES(stats), issues = VALUES(issues), fetched_at = VALUES(fetched_at)`,
    [
      siteId,
      latest
        ? JSON.stringify({
            day: latest.day,
            crawled: Number(latest.CrawledPages ?? 0),
            errors: Number(latest.CrawlErrors ?? 0),
            inIndex: Number(latest.InIndex ?? 0),
          })
        : null,
      JSON.stringify(issues.slice(0, 500)),
    ],
  );
}

export type BingCrawl = {
  stats: { day: string; crawled: number; errors: number; inIndex: number } | null;
  issues: CrawlIssue[];
  checkedAt: string;
};

export async function bingCrawl(siteId: number): Promise<BingCrawl | null> {
  const r = await first<{ stats: string | null; issues: string | null; fetched_at: Date | string }>(
    "SELECT stats, issues, fetched_at FROM bing_crawl WHERE site_id = ?",
    [siteId],
  );
  if (!r) return null;
  const parse = <T>(v: string | null, fallback: T): T => {
    try {
      return v ? (JSON.parse(v) as T) : fallback;
    } catch {
      return fallback;
    }
  };
  return {
    stats: parse(r.stats, null),
    issues: parse(r.issues, [] as CrawlIssue[]),
    checkedAt: new Date(r.fetched_at).toISOString(),
  };
}

/** Daily from the scheduler: sites whose Bing data is a day old, a few at a time. */
export async function syncDue(limit = 10, f: typeof fetch = fetch): Promise<number> {
  if (!bingConfigured()) return 0;
  const due = await rows<{ id: number }>(
    `SELECT s.id FROM sites s JOIN bing_connections c ON c.user_id = s.user_id AND c.error IS NULL
      WHERE s.bing_site IS NOT NULL
        AND (s.bing_synced_at IS NULL OR s.bing_synced_at < UTC_TIMESTAMP() - INTERVAL 20 HOUR)
      ORDER BY s.bing_synced_at IS NULL DESC, s.bing_synced_at LIMIT ?`,
    [limit],
  );
  let done = 0;
  for (const s of due) {
    try {
      await syncSite(Number(s.id), f);
      done += 1;
    } catch (error) {
      console.error("Bing sync failed for site", s.id, error);
      // Try again tomorrow, not every hour.
      await exec("UPDATE sites SET bing_synced_at = UTC_TIMESTAMP() WHERE id = ?", [s.id]);
    }
  }
  return done;
}

export async function isConnected(userId: number): Promise<boolean> {
  return Boolean(await first("SELECT 1 AS ok FROM bing_connections WHERE user_id = ?", [userId]));
}

/** Removes the connection and every stored Bing number for the owner's sites. */
export async function disconnectBing(userId: number): Promise<void> {
  const sites = await rows<{ id: number }>("SELECT id FROM sites WHERE user_id = ?", [userId]);
  for (const s of sites) {
    await exec("DELETE FROM bing_daily WHERE site_id = ?", [s.id]);
    await exec("DELETE FROM bing_weekly_rows WHERE site_id = ?", [s.id]);
    await exec("DELETE FROM bing_crawl WHERE site_id = ?", [s.id]);
  }
  await exec("UPDATE sites SET bing_site = NULL, bing_synced_at = NULL WHERE user_id = ?", [
    userId,
  ]);
  await exec("DELETE FROM bing_connections WHERE user_id = ?", [userId]);
}

export type BingState = {
  configured: boolean;
  connected: boolean;
  /** The owner allowed ForgeXD to submit pages to Bing. */
  canSubmit: boolean;
  error: string | null;
  compare: {
    betterOnBing: Split[];
    betterOnGoogle: Split[];
    missing: Array<{ url: string; clicks: number; submittedAt: string | null }>;
    /** Weeks of Bing data behind the comparison; under 4 is too few to judge. */
    weeks: number;
  } | null;
  site: {
    url: string;
    bingSite: string | null;
    syncedAt: string | null;
    clicks: { now: number; before: number | null } | null;
    top: Array<{ query: string; clicks: number; impressions: number; position: number }>;
  } | null;
};

/** Bing clicks over the latest 28 days and the 28 before, for one site. */
export async function bingClicks(
  siteId: number,
): Promise<{ now: number; before: number | null } | null> {
  const span = await first<{ hi: Date | string | null }>(
    "SELECT MAX(day) AS hi FROM bing_daily WHERE site_id = ?",
    [siteId],
  );
  if (!span?.hi) return null;
  const hi =
    span.hi instanceof Date ? span.hi.toISOString().slice(0, 10) : String(span.hi).slice(0, 10);
  const r = await first<{ now: number; prior: number; bd: number }>(
    `SELECT SUM(CASE WHEN day > ? - INTERVAL 28 DAY THEN clicks ELSE 0 END) AS now,
            SUM(CASE WHEN day <= ? - INTERVAL 28 DAY THEN clicks ELSE 0 END) AS prior,
            SUM(day <= ? - INTERVAL 28 DAY) AS bd
       FROM bing_daily WHERE site_id = ? AND day > ? - INTERVAL 56 DAY AND day <= ?`,
    [hi, hi, hi, siteId, hi, hi],
  );
  if (!r) return null;
  return { now: Number(r.now ?? 0), before: Number(r.bd ?? 0) >= 21 ? Number(r.prior ?? 0) : null };
}

export async function bingState(userId: number, siteId: number | null): Promise<BingState> {
  const c = await first<{ error: string | null; can_submit: number }>(
    "SELECT error, can_submit FROM bing_connections WHERE user_id = ?",
    [userId],
  );
  const out: BingState = {
    configured: bingConfigured(),
    connected: Boolean(c),
    canSubmit: Boolean(Number(c?.can_submit ?? 0)),
    error: c?.error ?? null,
    compare: null,
    site: null,
  };
  if (!siteId) return out;
  const s = await first<{
    url: string;
    bing_site: string | null;
    bing_synced_at: Date | string | null;
  }>("SELECT url, bing_site, bing_synced_at FROM sites WHERE id = ?", [siteId]);
  if (!s) return out;
  const latest = await first<{ week: Date | string | null }>(
    "SELECT MAX(week) AS week FROM bing_weekly_rows WHERE site_id = ? AND dim = 'query'",
    [siteId],
  );
  const top = latest?.week
    ? await rows<{ item: string; clicks: number; impressions: number; position: number }>(
        `SELECT item, SUM(clicks) AS clicks, SUM(impressions) AS impressions,
                SUM(position * impressions) / NULLIF(SUM(impressions), 0) AS position
           FROM bing_weekly_rows WHERE site_id = ? AND dim = 'query' AND week > ? - INTERVAL 28 DAY
          GROUP BY item_hash, item ORDER BY clicks DESC, impressions DESC LIMIT 15`,
        [siteId, latest.week],
      )
    : [];
  if (s.bing_site) out.compare = await compareFor(siteId).catch(() => null);
  out.site = {
    url: s.url,
    bingSite: s.bing_site,
    syncedAt: s.bing_synced_at ? new Date(s.bing_synced_at).toISOString() : null,
    clicks: await bingClicks(siteId),
    top: top.map((t) => ({
      query: t.item,
      clicks: Number(t.clicks),
      impressions: Number(t.impressions),
      position: Number(t.position ?? 0),
    })),
  };
  return out;
}

// ---------- Google and Bing compared (9 December 2026) ----------

async function lastWeeks(table: string, siteId: number, dim: string, n: number): Promise<string[]> {
  const list = await rows<{ week: Date | string }>(
    `SELECT DISTINCT week FROM ${table} WHERE site_id = ? AND dim = ? AND item <> '' ORDER BY week DESC LIMIT ?`,
    [siteId, dim, n],
  );
  return list.map((w) =>
    (w.week instanceof Date ? w.week.toISOString() : String(w.week)).slice(0, 10),
  );
}

async function totals(
  table: string,
  siteId: number,
  dim: string,
  weeks: string[],
): Promise<EngineRow[]> {
  if (!weeks.length) return [];
  const list = await rows<{ item: string; clicks: number; impressions: number; pos: number }>(
    `SELECT item, SUM(clicks) AS clicks, SUM(impressions) AS impressions,
            SUM(position * impressions) / NULLIF(SUM(impressions), 0) AS pos
       FROM ${table} WHERE site_id = ? AND dim = ? AND week IN (${weeks.map(() => "?").join(",")})
      GROUP BY item_hash, item`,
    [siteId, dim, ...weeks],
  );
  return list.map((r) => ({
    key: r.item,
    clicks: Number(r.clicks),
    impressions: Number(r.impressions),
    position: Number(r.pos ?? 0),
  }));
}

/** The last four weeks of each engine, compared; pages over the last twelve weeks of Bing. */
export async function compareFor(siteId: number): Promise<NonNullable<BingState["compare"]>> {
  const bingWeeks = await lastWeeks("bing_weekly_rows", siteId, "query", 12);
  const googleWeeks = await lastWeeks("gsc_weekly_rows", siteId, "query", 4);
  const { betterOnBing, betterOnGoogle } = compareEngines(
    await totals("gsc_weekly_rows", siteId, "query", googleWeeks),
    await totals("bing_weekly_rows", siteId, "query", bingWeeks.slice(0, 4)),
  );
  const bingPageWeeks = await lastWeeks("bing_weekly_rows", siteId, "page", 12);
  const googlePageWeeks = await lastWeeks("gsc_weekly_rows", siteId, "page", 4);
  const missing =
    bingPageWeeks.length >= 4
      ? missingOnBing(
          await totals("gsc_weekly_rows", siteId, "page", googlePageWeeks),
          await totals("bing_weekly_rows", siteId, "page", bingPageWeeks),
        )
      : [];
  const sent = missing.length
    ? await rows<{ url: string; submitted_at: Date | string }>(
        "SELECT url, submitted_at FROM bing_submissions WHERE site_id = ?",
        [siteId],
      )
    : [];
  const sentAt = new Map(sent.map((x) => [x.url, new Date(x.submitted_at).toISOString()]));
  return {
    betterOnBing,
    betterOnGoogle,
    missing: missing.map((p) => ({
      url: p.key,
      clicks: p.clicks,
      submittedAt: sentAt.get(p.key) ?? null,
    })),
    weeks: bingWeeks.length,
  };
}

const MAX_SUBMIT = 10;

/**
 * Submits up to ten pages Bing has not shown, with the owner's permission.
 * Pages already submitted are skipped. Returns how many were sent.
 */
export async function submitMissing(
  userId: number,
  siteId: number,
  f: typeof fetch = fetch,
): Promise<number> {
  const c = await first<{ can_submit: number }>(
    "SELECT can_submit FROM bing_connections WHERE user_id = ?",
    [userId],
  );
  if (!Number(c?.can_submit ?? 0))
    throw new BingError("Allow ForgeXD to submit pages to Bing first.");
  const site = await first<{ bing_site: string | null; user_id: number }>(
    "SELECT bing_site, user_id FROM sites WHERE id = ?",
    [siteId],
  );
  if (!site?.bing_site || Number(site.user_id) !== userId)
    throw new BingError("This site is not matched in Bing.");
  const compare = await compareFor(siteId);
  const urls = compare.missing
    .filter((m) => !m.submittedAt)
    .map((m) => m.url)
    .slice(0, MAX_SUBMIT);
  if (!urls.length) return 0;
  await api(userId, "SubmitUrlBatch", {}, f, { siteUrl: site.bing_site, urlList: urls });
  for (const url of urls)
    await exec(
      "INSERT IGNORE INTO bing_submissions (site_id, url_hash, url, submitted_at) VALUES (?, ?, ?, UTC_TIMESTAMP())",
      [siteId, sha1(url), url],
    );
  return urls.length;
}
