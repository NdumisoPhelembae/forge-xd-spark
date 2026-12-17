// Usage counts from the ForgeXD SEO Audit phone app (14 December 2026), shown
// on the admin page's "SEO Audit app" tab. Modelled on the GhostTraders tools
// analytics: no sign in, no cookies, no IP address kept, no device or
// advertising IDs. The app makes up a random install id and a random session
// id; events never carry what people type (no keyphrases, page addresses,
// file names, content or email addresses). Since 16 December 2026 an audit also
// carries how long the page took to load and to check, and a failed audit its
// reason, for the speed diagnostics.
//
// Shared by the route (cleaning) and the admin (labels). No server imports.

/** Every event the app may send, with the extra fields each one may carry. */
export const APP_EVENTS = {
  app_opened: [],
  audit_run: ["source", "content_type", "band", "score", "fetch_ms", "audit_ms"],
  audit_failed: ["source", "reason", "fetch_ms"],
  file_read: ["file_type"],
  report_emailed: [],
  fix_list_shared: [],
  pdf_saved: [],
  run_again: [],
  showcase_viewed: ["origin"],
  site_opened: ["page", "origin"],
} as const;

export type AppEventName = keyof typeof APP_EVENTS;

const SOURCES = ["url", "file", "paste"] as const;
const CONTENT_TYPES = ["standard", "cornerstone", "product"] as const;
export const BANDS = ["major", "needs_work", "good", "great", "too_short"] as const;
const FILE_TYPES = ["docx", "pdf", "html", "htm", "md", "markdown", "txt", "other"] as const;
const PLATFORMS = ["android", "ios", "web"] as const;
export const FAIL_REASONS = [
  "bad_address",
  "blocked",
  "network",
  "timeout",
  "http_4xx",
  "http_5xx",
  "not_html",
  "too_large",
  "other",
] as const;
/** Longest time an app may report, in milliseconds; more is a clock problem. */
const MAX_MS = 600_000;

/** Most events one request may carry; the app sends small batches. */
export const MAX_EVENTS_PER_BATCH = 50;
/** Largest request body accepted. */
export const MAX_APP_EVENTS_BODY = 20_000;
/** How long events are kept. */
export const APP_EVENTS_RETENTION_DAYS = 395;
/** Days and hours on the admin are South African time. */
export const REPORT_OFFSET_HOURS = 2;

export type AppEventRow = {
  createdAt: Date;
  day: string;
  hour: number;
  installId: string;
  sessionId: string;
  name: AppEventName;
  source: string | null;
  contentType: string | null;
  band: string | null;
  score: number | null;
  fileType: string | null;
  page: string | null;
  origin: string | null;
  fetchMs: number | null;
  auditMs: number | null;
  reason: string | null;
  platform: string;
  osVersion: string | null;
  appVersion: string | null;
  tz: string | null;
  lang: string | null;
};

const obj = (d: unknown) =>
  (typeof d === "object" && d !== null && !Array.isArray(d) ? d : {}) as Record<string, unknown>;

const ID = /^[a-f0-9]{32}$/;
const oneOf = <T extends string>(list: readonly T[], value: unknown): T | null =>
  list.find((item) => item === value) ?? null;
const short = (value: unknown, pattern: RegExp, max: number): string | null => {
  const text = typeof value === "string" ? value.trim().slice(0, max) : "";
  return text && pattern.test(text) ? text : null;
};

/** The South African day (YYYY-MM-DD) and hour of a moment. */
export function reportDayHour(at: Date): { day: string; hour: number } {
  const local = new Date(at.getTime() + REPORT_OFFSET_HOURS * 3_600_000);
  return { day: local.toISOString().slice(0, 10), hour: local.getUTCHours() };
}

/** A site page path for the counts: only a plain path on forgexd.studio. */
function cleanPage(value: unknown): string | null {
  const path = typeof value === "string" ? value.split(/[?#]/)[0]!.trim() : "";
  return /^\/[a-z0-9/_.-]{0,119}$/i.test(path) && !path.includes("..") ? path.toLowerCase() : null;
}

/**
 * Turns what the app sent into rows to store, dropping anything unknown.
 * Null when the batch itself is not one the app would send.
 */
export function cleanAppBatch(body: unknown, now = new Date()): AppEventRow[] | null {
  const b = obj(body);
  const installId = typeof b["install"] === "string" ? b["install"] : "";
  const sessionId = typeof b["session"] === "string" ? b["session"] : "";
  if (!ID.test(installId) || !ID.test(sessionId)) return null;
  const events = Array.isArray(b["events"]) ? b["events"].slice(0, MAX_EVENTS_PER_BATCH) : [];
  if (!events.length) return null;

  const platform = oneOf(PLATFORMS, b["platform"]) ?? "android";
  const osVersion = short(b["os"], /^[0-9a-z._ -]+$/i, 16);
  const appVersion = short(b["version"], /^[0-9a-z._+-]+$/i, 16);
  const tz = short(b["tz"], /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/, 64);
  const lang = short(b["lang"], /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/i, 16);

  const rows: AppEventRow[] = [];
  for (const raw of events) {
    const e = obj(raw);
    const name = Object.keys(APP_EVENTS).find((key) => key === e["name"]) as
      AppEventName | undefined;
    if (!name) continue;
    const allowed: readonly string[] = APP_EVENTS[name];
    const p = obj(e["props"]);
    const pick = (key: string) => (allowed.includes(key) ? p[key] : undefined);

    // The app's own clock, when it is close to ours; otherwise now.
    const sent = Number(e["t"]);
    const createdAt =
      Number.isFinite(sent) &&
      sent <= now.getTime() + 60_000 &&
      sent >= now.getTime() - 3 * 86_400_000
        ? new Date(sent)
        : now;
    const score = Number(pick("score"));
    const ms = (key: string) => {
      const v = Number(pick(key));
      return pick(key) !== undefined && Number.isFinite(v) && v >= 0 && v <= MAX_MS
        ? Math.round(v)
        : null;
    };

    rows.push({
      createdAt,
      ...reportDayHour(createdAt),
      installId,
      sessionId,
      name,
      source: oneOf(SOURCES, pick("source")),
      contentType: oneOf(CONTENT_TYPES, pick("content_type")),
      band: oneOf(BANDS, pick("band")),
      score:
        pick("score") !== undefined && Number.isFinite(score)
          ? Math.max(0, Math.min(100, Math.round(score)))
          : null,
      fileType: oneOf(FILE_TYPES, pick("file_type")),
      page: cleanPage(pick("page")),
      origin: short(pick("origin"), /^[a-z_]+$/, 24),
      fetchMs: ms("fetch_ms"),
      auditMs: ms("audit_ms"),
      reason: oneOf(FAIL_REASONS, pick("reason")),
      platform,
      osVersion,
      appVersion,
      tz,
      lang: lang?.toLowerCase() ?? null,
    });
  }
  return rows;
}

/** Plain names for the admin. */
export const SOURCE_NAME: Record<string, string> = { url: "URL", file: "Upload", paste: "Paste" };
export const CONTENT_TYPE_NAME: Record<string, string> = {
  standard: "Standard page",
  cornerstone: "Cornerstone",
  product: "Product page",
};
export const BAND_NAME: Record<string, string> = {
  great: "Great, ready to publish",
  good: "Good, a few fixes first",
  needs_work: "Needs real work",
  major: "Major issues",
  too_short: "Too short to score",
};
export const ORIGIN_NAME: Record<string, string> = {
  menu: "Menu",
  result: "After a result",
  about: "About screen",
  showcase: "SEO Intelligence screen",
  showcase_result: "SEO Intelligence screen, after a result",
  email_report: "Email report card",
};
export const REASON_NAME: Record<string, string> = {
  bad_address: "Address not valid",
  blocked: "Not a public website",
  network: "Could not connect",
  timeout: "Page too slow (15 seconds)",
  http_4xx: "Page error (4xx)",
  http_5xx: "Server error (5xx)",
  not_html: "Not a web page",
  too_large: "Page over 2 MB",
  other: "Other",
};
