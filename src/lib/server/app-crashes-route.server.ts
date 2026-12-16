// POST /api/app-crashes: crash and error reports from the ForgeXD SEO Audit
// phone app (16 December 2026), shown on the admin page's "SEO Audit app" tab.
// Works like /api/app-events: it always answers 204 so the app never waits,
// limits each address in memory (the address is never stored) and keeps only
// the fields in app-crashes.ts. A report sent twice is stored once. Server only.
import {
  APP_CRASHES_RETENTION_DAYS,
  MAX_APP_CRASHES_BODY,
  cleanCrashBatch,
  type AppCrashRow,
} from "../app-crashes";

export const APP_CRASHES_API_PATH = "/api/app-crashes";

/** Requests one address may send a minute; a phone sends a few at most. */
const PER_MINUTE = 10;
const windows = new Map<string, { start: number; count: number }>();

/** True when this address has sent too much in the last minute. */
export function overCrashLimit(ip: string, now = Date.now()): boolean {
  if (windows.size > 20_000) windows.clear();
  const w = windows.get(ip);
  if (!w || now - w.start > 60_000) {
    windows.set(ip, { start: now, count: 1 });
    return false;
  }
  w.count += 1;
  return w.count > PER_MINUTE;
}

export type AppCrashesDeps = {
  databaseReady: () => boolean;
  store: (rows: AppCrashRow[]) => Promise<void>;
  prune: () => Promise<void>;
};

const noContent = () =>
  new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

async function defaultDeps(): Promise<AppCrashesDeps> {
  const { background, exec, isDatabaseConfigured } = await import("./db.server");
  return {
    databaseReady: isDatabaseConfigured,
    store: async (rows) => {
      const values = rows.map((r) => [
        r.reportId,
        r.createdAt,
        r.day,
        r.installId,
        r.sessionId,
        r.kind,
        r.screen,
        r.errorName,
        r.message,
        r.stack,
        r.fingerprint,
        r.platform,
        r.osVersion,
        r.appVersion,
      ]);
      await exec(
        `INSERT IGNORE INTO app_crashes (report_id, created_at, day, install_id, session_id, kind,
          screen, error_name, message, stack, fingerprint, platform, os_version, app_version)
         VALUES ?`,
        [values],
      );
    },
    prune: async () =>
      background(() =>
        exec("DELETE FROM app_crashes WHERE created_at < UTC_TIMESTAMP() - INTERVAL ? DAY", [
          APP_CRASHES_RETENTION_DAYS,
        ]),
      ),
  };
}

export async function handleAppCrashesApi(
  request: Request,
  deps?: AppCrashesDeps,
): Promise<Response> {
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { allow: "POST" } });
  try {
    if (Number(request.headers.get("content-length") ?? 0) > MAX_APP_CRASHES_BODY)
      return noContent();
    // xCloud's proxy sets X-Forwarded-For; the address is only used for the limit.
    const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || "unknown";
    if (overCrashLimit(ip)) return noContent();
    const body = await request.text();
    if (body.length > MAX_APP_CRASHES_BODY) return noContent();
    const rows = cleanCrashBatch(JSON.parse(body));
    if (!rows?.length) return noContent();
    const work = deps ?? (await defaultDeps());
    if (!work.databaseReady()) return noContent();
    await work.store(rows);
    // Now and then, drop reports older than the retention period.
    if (Math.random() < 0.05) await work.prune();
  } catch (error) {
    if (!(error instanceof SyntaxError)) console.error("App crash reports failed:", error);
  }
  return noContent();
}
