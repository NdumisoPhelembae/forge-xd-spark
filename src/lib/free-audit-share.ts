// "Email me this report" for the free on-page audit (11 December 2026,
// Ndumiso's decision: email only, no account, no browser history, no tracking).
// After an audit, a visitor can have a private link to a saved copy emailed to
// them, come back after fixing the page and run it again for a before and
// after. Pure helpers, safe on the client and the server.

import { readSavedAudit, type SavedAudit } from "./seo-audit-report";
import type { AuditCheck, AuditResult } from "./seo-audit";

/** What the browser sends: the saved audit without the pasted content. */
export type SharedAudit = Omit<SavedAudit, "version" | "content">;

/** The saved report as it is stored and shown on its page. */
export type StoredFreeAudit = SharedAudit & { result: AuditResult };

/** Report emails one network address can ask for in an hour and in a day. */
export const IP_HOURLY_LIMIT = 5;
export const IP_DAILY_LIMIT = 20;
/** Report emails one address can receive in a day. */
export const ADDRESS_DAILY_LIMIT = 3;
/** Report emails in total a day, unless FREE_REPORT_EMAIL_DAILY_LIMIT says otherwise. */
export const DEFAULT_DAILY_LIMIT = 40;
/** Saved reports are deleted after this many days. */
export const REPORT_KEEP_DAYS = 365;
/** The scrambled email and network address are cleared after this many days. */
export const LIMIT_KEEP_DAYS = 30;
/** Largest saved report, well above a real audit without its draft. */
export const MAX_REPORT_BYTES = 300_000;

export const REPORT_PATH = "/audit";

const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;

/** A single, lower case email address, or null when it is not one. */
export function cleanEmail(raw: unknown): string | null {
  const email = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (!email || email.length > 254 || !EMAIL.test(email)) return null;
  return email;
}

/** A report link token as made by randomToken(24): 32 URL safe characters. */
export function isReportToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{32}$/.test(token);
}

/**
 * Checks an audit sent from the browser and keeps only what the report page
 * needs. The pasted or uploaded draft is never kept; only the result, the
 * settings and the page address are. Null when it is not a finished audit.
 */
export function cleanSharedAudit(raw: unknown): StoredFreeAudit | null {
  if (!raw || typeof raw !== "object") return null;
  let saved: SavedAudit | null;
  try {
    saved = readSavedAudit(JSON.stringify({ ...(raw as object), version: 1, content: "" }));
  } catch {
    return null;
  }
  if (!saved?.result || !saved.keyphrase.trim()) return null;
  const { version: _version, content: _content, ...rest } = saved;
  const result = saved.result;
  const stored: StoredFreeAudit = {
    ...rest,
    // A URL audit has no file; a pasted or uploaded one has no page address.
    url: saved.source === "url" ? saved.url : "",
    auditedUrl: saved.source === "url" ? saved.auditedUrl : "",
    fileName: saved.source === "file" ? saved.fileName : "",
    savedAt: validDate(saved.savedAt) ?? new Date().toISOString(),
    result,
  };
  if (stored.source === "url" && !isHttpUrl(stored.auditedUrl || stored.url)) return null;
  if (JSON.stringify(stored).length > MAX_REPORT_BYTES) return null;
  return stored;
}

function validDate(value: string): string | null {
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** The page the report is about, as shown to people: the address, file name or "pasted content". */
export function reportSubject(
  audit: Pick<SharedAudit, "source" | "url" | "auditedUrl" | "fileName">,
) {
  if (audit.source === "url") return audit.auditedUrl || audit.url;
  if (audit.source === "file" && audit.fileName) return audit.fileName;
  return "";
}

// ---------- before and after ----------

const OPEN = (check: AuditCheck) => check.status === "fail" || check.status === "warning";

export type AuditComparison = {
  before: number;
  after: number;
  change: number;
  /** Open in the saved report, passing (or only a note) now. */
  fixed: AuditCheck[];
  /** Open then and still open now (shown as they are now). */
  stillOpen: AuditCheck[];
  /** Passing then, open now. */
  newIssues: AuditCheck[];
};

/** What changed between the saved audit and a new run of the same page and keyphrase. */
export function compareAudits(before: AuditResult, after: AuditResult): AuditComparison {
  const then = new Map(before.checks.map((check) => [check.id, check]));
  const fixed: AuditCheck[] = [];
  const stillOpen: AuditCheck[] = [];
  const newIssues: AuditCheck[] = [];
  const seen = new Set<string>();
  for (const now of after.checks) {
    seen.add(now.id);
    const old = then.get(now.id);
    if (OPEN(now)) {
      // Open now: still open if it was open then, otherwise new (also when the
      // check did not appear in the saved audit at all).
      if (old && OPEN(old)) stillOpen.push(now);
      else newIssues.push(now);
    } else if (old && OPEN(old)) {
      fixed.push(old);
    }
  }
  // A check that was open and no longer applies (for example no images now).
  for (const old of before.checks) if (!seen.has(old.id) && OPEN(old)) fixed.push(old);
  const byPriority = (a: AuditCheck, b: AuditCheck) => b.weight - a.weight;
  return {
    before: before.score,
    after: after.score,
    change: after.score - before.score,
    fixed: fixed.sort(byPriority),
    stillOpen: stillOpen.sort(byPriority),
    newIssues: newIssues.sort(byPriority),
  };
}

/** The total a day for report emails, from FREE_REPORT_EMAIL_DAILY_LIMIT or the default. */
export function dailyReportLimit(raw: string | undefined): number {
  if (!raw?.trim()) return DEFAULT_DAILY_LIMIT;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : DEFAULT_DAILY_LIMIT;
}
