// POST /api/app-events: usage counts from the ForgeXD SEO Audit phone app
// (14 December 2026), shown on the admin page's "SEO Audit app" tab. Works
// like the GhostTraders tools collector: it always answers 204 so the app
// never waits or retries, limits each address in memory (the address is never
// stored) and keeps only the fields in APP_EVENTS. Server only.
import {
  APP_EVENTS_RETENTION_DAYS,
  MAX_APP_EVENTS_BODY,
  cleanAppBatch,
  type AppEventRow,
} from "../app-events";

export const APP_EVENTS_API_PATH = "/api/app-events";

/** Requests one address may send a minute; the app sends a few at most. */
const PER_MINUTE = 30;
const windows = new Map<string, { start: number; count: number }>();

/** True when this address has sent too much in the last minute. */
export function overLimit(ip: string, now = Date.now()): boolean {
  if (windows.size > 20_000) windows.clear();
  const w = windows.get(ip);
  if (!w || now - w.start > 60_000) {
    windows.set(ip, { start: now, count: 1 });
    return false;
  }
  w.count += 1;
  return w.count > PER_MINUTE;
}

export type AppEventsDeps = {
  databaseReady: () => boolean;
  store: (rows: AppEventRow[]) => Promise<void>;
  prune: () => Promise<void>;
};

const noContent = () =>
  new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

async function defaultDeps(): Promise<AppEventsDeps> {
  const { background, exec, isDatabaseConfigured } = await import("./db.server");
  return {
    databaseReady: isDatabaseConfigured,
    store: async (rows) => {
      const values = rows.map((r) => [
        r.createdAt,
        r.day,
        r.hour,
        r.installId,
        r.sessionId,
        r.name,
        r.source,
        r.contentType,
        r.band,
        r.score,
        r.fileType,
        r.page,
        r.origin,
        r.fetchMs,
        r.auditMs,
        r.reason,
        r.platform,
        r.osVersion,
        r.appVersion,
        r.tz,
        r.lang,
      ]);
      await exec(
        `INSERT INTO app_events (created_at, day, hour, install_id, session_id, name, source,
          content_type, band, score, file_type, page, origin, fetch_ms, audit_ms, reason, platform,
          os_version, app_version, tz, lang) VALUES ?`,
        [values],
      );
    },
    prune: async () =>
      background(() =>
        exec("DELETE FROM app_events WHERE created_at < UTC_TIMESTAMP() - INTERVAL ? DAY", [
          APP_EVENTS_RETENTION_DAYS,
        ]),
      ),
  };
}

export async function handleAppEventsApi(
  request: Request,
  deps?: AppEventsDeps,
): Promise<Response> {
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { allow: "POST" } });
  try {
    if (Number(request.headers.get("content-length") ?? 0) > MAX_APP_EVENTS_BODY)
      return noContent();
    // xCloud's proxy sets X-Forwarded-For; the address is only used for the limit.
    const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || "unknown";
    if (overLimit(ip)) return noContent();
    const text = await request.text();
    if (text.length > MAX_APP_EVENTS_BODY) return noContent();
    const rows = cleanAppBatch(JSON.parse(text));
    if (!rows?.length) return noContent();
    const work = deps ?? (await defaultDeps());
    if (!work.databaseReady()) return noContent();
    await work.store(rows);
    // Now and then, drop events older than the retention period.
    if (Math.random() < 0.01) await work.prune();
  } catch (error) {
    if (!(error instanceof SyntaxError)) console.error("App events failed:", error);
  }
  return noContent();
}
