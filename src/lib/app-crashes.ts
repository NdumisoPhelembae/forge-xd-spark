// Crash and error reports from the ForgeXD SEO Audit phone app (16 December
// 2026), shown on the admin page's "SEO Audit app" tab so ForgeXD can find and
// fix what breaks. Built like the app's usage counts (app-events.ts): no sign
// in, no third party service, no IP address kept, the same random app ID, and
// the app's About switch turns it off. The app takes web addresses, email
// addresses and long numbers out of each report; this file does it again and
// keeps only short, known fields.
//
// Shared by the route (cleaning) and the admin (labels). No server imports.

/** Most reports one request may carry. */
export const MAX_CRASHES_PER_BATCH = 10;
/** Largest request body accepted. */
export const MAX_APP_CRASHES_BODY = 60_000;
/** How long reports are kept. */
export const APP_CRASHES_RETENTION_DAYS = 90;

const KINDS = ["crash", "error"] as const;
const PLATFORMS = ["android", "ios", "web"] as const;
const ID = /^[a-f0-9]{32}$/;

export type AppCrashRow = {
  reportId: string;
  createdAt: Date;
  day: string;
  installId: string;
  sessionId: string;
  kind: (typeof KINDS)[number];
  screen: string | null;
  errorName: string;
  message: string;
  stack: string;
  fingerprint: string;
  platform: string;
  osVersion: string | null;
  appVersion: string | null;
};

const obj = (d: unknown) =>
  (typeof d === "object" && d !== null && !Array.isArray(d) ? d : {}) as Record<string, unknown>;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const short = (value: unknown, pattern: RegExp, max: number): string | null => {
  const t = typeof value === "string" ? value.trim().slice(0, max) : "";
  return t && pattern.test(t) ? t : null;
};

/** Takes out anything that could point to a page, a person or what they typed. */
export function scrubCrashText(value: string): string {
  return (
    value
      .replace(/\b(?:https?|ftp):\/\/[^\s'")\]]+/gi, "[address]")
      .replace(/\bwww\.[^\s'")\]]+/gi, "[address]")
      .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]")
      .replace(/\d{7,}/g, "[number]")
      // Control characters other than new lines.
      .split("")
      .filter((ch) => {
        const code = ch.charCodeAt(0);
        return code === 10 || (code >= 32 && code !== 127);
      })
      .join("")
  );
}

/** The South African day (YYYY-MM-DD) of a moment, like the usage counts. */
function reportDay(at: Date): string {
  return new Date(at.getTime() + 2 * 3_600_000).toISOString().slice(0, 10);
}

/** A short hash, so the same error from many phones groups together. */
export function crashFingerprint(name: string, message: string, stack: string): string {
  // Numbers in a message (sizes, codes) and column positions change between
  // phones and builds; the first code frame's function name does not.
  const topFrame = (stack.split("\n")[0] ?? "").replace(/[:(]?\S*:\d+:\d+\)?/g, "").trim();
  const key = `${name}|${message.replace(/\d+/g, "#")}|${topFrame}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

/**
 * Turns what the app sent into rows to store, dropping anything unknown.
 * Null when the batch itself is not one the app would send.
 */
export function cleanCrashBatch(body: unknown, now = new Date()): AppCrashRow[] | null {
  const b = obj(body);
  const installId = typeof b["install"] === "string" ? b["install"] : "";
  const sessionId = typeof b["session"] === "string" ? b["session"] : "";
  if (!ID.test(installId) || !ID.test(sessionId)) return null;
  const reports = Array.isArray(b["reports"]) ? b["reports"].slice(0, MAX_CRASHES_PER_BATCH) : [];
  if (!reports.length) return null;

  const platform = PLATFORMS.find((p) => p === b["platform"]) ?? "android";
  const osVersion = short(b["os"], /^[0-9a-z._ -]+$/i, 16);
  const batchVersion = short(b["version"], /^[0-9a-z._+-]+$/i, 16);

  const rows: AppCrashRow[] = [];
  for (const raw of reports) {
    const r = obj(raw);
    const reportId = typeof r["id"] === "string" && ID.test(r["id"]) ? r["id"] : null;
    const kind = KINDS.find((k) => k === r["kind"]);
    if (!reportId || !kind) continue;
    const errorName = scrubCrashText(text(r["name"], 64)).trim() || "Error";
    const message = scrubCrashText(text(r["message"], 300)).trim();
    const stack = scrubCrashText(text(r["stack"], 4000)).trim();
    // Reports may wait on a phone for days before it goes online again.
    const sent = Number(r["t"]);
    const createdAt =
      Number.isFinite(sent) &&
      sent <= now.getTime() + 60_000 &&
      sent >= now.getTime() - 30 * 86_400_000
        ? new Date(sent)
        : now;
    const screenText = typeof r["screen"] === "string" ? r["screen"] : "";
    rows.push({
      reportId,
      createdAt,
      day: reportDay(createdAt),
      installId,
      sessionId,
      kind,
      screen: /^\/[a-z0-9/_-]{0,31}$/.test(screenText) ? screenText : null,
      errorName,
      message,
      stack,
      fingerprint: crashFingerprint(errorName, message, stack),
      platform,
      osVersion,
      appVersion: short(r["version"], /^[0-9a-z._+-]+$/i, 16) ?? batchVersion,
    });
  }
  return rows;
}

/** Plain names for the admin. */
export const CRASH_KIND_NAME: Record<string, string> = {
  crash: "App closed",
  error: "Caught, error screen shown",
};
export const SCREEN_NAME: Record<string, string> = {
  "/": "Audit form",
  "/results": "Results",
  "/about": "About",
  "/showcase": "SEO Intelligence",
};
