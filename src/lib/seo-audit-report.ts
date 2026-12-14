// The free on-page audit's report helpers (11 December 2026, from user
// feedback): the last audit is kept in this browser so a reload does not lose
// the draft, keyphrase or score, and the fix list can be copied as plain text.
// Pure, safe on the client and the server.

import { absoluteUrl } from "./site-url";
import { DRAFT_NOTHING_TO_FIX, LIVE_NOTHING_TO_FIX, shownBand } from "./live-bands";
import {
  prioritisedFixes,
  type AuditCheck,
  type AuditResult,
  type AuditStatus,
  type ContentType,
} from "./seo-audit";

export type AuditSource = "paste" | "file" | "url";

export type SavedAudit = {
  version: 1;
  source: AuditSource;
  /** Pasted or uploaded content. Never the raw source of a fetched page. */
  content: string;
  keyphrase: string;
  contentType: ContentType;
  seoTitle: string;
  metaDescription: string;
  slug: string;
  url: string;
  fileName: string;
  /** The page a URL audit landed on, after redirects. */
  auditedUrl: string;
  redirectNote: string;
  result: AuditResult | null;
  savedAt: string;
};

export const SAVED_AUDIT_KEY = "forgexd.freeAudit.last";
export const SAVED_AUDIT_EMBED_KEY = "forgexd.freeAudit.last.embed";
/** Longest draft kept in the browser, well inside storage limits. */
export const SAVED_CONTENT_MAX = 200_000;

const SOURCES: AuditSource[] = ["paste", "file", "url"];
const TYPES: ContentType[] = ["standard", "cornerstone", "product"];
const STATUSES: AuditStatus[] = ["pass", "warning", "fail", "info"];

const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

function cleanResult(raw: unknown): AuditResult | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const score = Number(r["score"]);
  if (!Number.isFinite(score) || score < 0 || score > 100) return null;
  if (!Array.isArray(r["checks"])) return null;
  const checks = r["checks"].filter(
    (item): item is AuditCheck =>
      !!item &&
      typeof item === "object" &&
      typeof (item as AuditCheck).id === "string" &&
      typeof (item as AuditCheck).title === "string" &&
      typeof (item as AuditCheck).message === "string" &&
      STATUSES.includes((item as AuditCheck).status),
  );
  if (!checks.length) return null;
  const summary = r["summary"] as AuditResult["summary"] | undefined;
  if (!summary || typeof summary !== "object") return null;
  return {
    ...(r as unknown as AuditResult),
    score,
    checks,
    outline: Array.isArray(r["outline"]) ? (r["outline"] as AuditResult["outline"]) : [],
    social: (r["social"] as AuditResult["social"]) ?? null,
  };
}

/** Reads a saved audit back from storage, or null when it is missing or not one. */
export function readSavedAudit(raw: string | null): SavedAudit | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const r = parsed as Record<string, unknown>;
  if (r["version"] !== 1) return null;
  const source = SOURCES.includes(r["source"] as AuditSource)
    ? (r["source"] as AuditSource)
    : "paste";
  const contentType = TYPES.includes(r["contentType"] as ContentType)
    ? (r["contentType"] as ContentType)
    : "standard";
  const saved: SavedAudit = {
    version: 1,
    source,
    content: str(r["content"], SAVED_CONTENT_MAX),
    keyphrase: str(r["keyphrase"], 300),
    contentType,
    seoTitle: str(r["seoTitle"], 600),
    metaDescription: str(r["metaDescription"], 1000),
    slug: str(r["slug"], 2048),
    url: str(r["url"], 2048),
    fileName: str(r["fileName"], 300),
    auditedUrl: str(r["auditedUrl"], 2048),
    redirectNote: str(r["redirectNote"], 5000),
    result: cleanResult(r["result"]),
    savedAt: str(r["savedAt"], 40),
  };
  const empty =
    !saved.content.trim() && !saved.keyphrase.trim() && !saved.url.trim() && !saved.result;
  return empty ? null : saved;
}

/** Serialises an audit for storage, trimming a long draft to fit. */
export function serialiseAudit(audit: Omit<SavedAudit, "version">): string {
  return JSON.stringify({
    ...audit,
    version: 1,
    content: audit.content.slice(0, SAVED_CONTENT_MAX),
  } satisfies SavedAudit);
}

const STATUS_LABEL: Record<AuditStatus, string> = {
  fail: "Fix",
  warning: "Review",
  pass: "Pass",
  info: "Note",
};

/**
 * The fix list as plain text, ready to paste into a task list, a document or an
 * email to a client.
 */
export function fixListText(
  result: AuditResult,
  details: { keyphrase: string; url?: string; fileName?: string; checkedAt?: Date },
): string {
  const fixes = prioritisedFixes(result.checks);
  const date = (details.checkedAt ?? new Date()).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const page = details.url || details.fileName || "Pasted content";
  const lines = [
    "On page SEO audit by ForgeXD",
    `Page: ${page}`,
    `Focus keyphrase: ${details.keyphrase.trim()}`,
    `Score: ${result.score} out of 100 (${shownBand(result.band, !!details.url)})`,
    `Words: ${result.wordCount.toLocaleString("en-US")}`,
    `Checked: ${date}`,
    "",
  ];
  if (!fixes.length) {
    lines.push(details.url ? LIVE_NOTHING_TO_FIX : DRAFT_NOTHING_TO_FIX);
  } else {
    lines.push(`Fix these first (${fixes.length})`);
    fixes.forEach((check, index) => {
      lines.push(`${index + 1}. [${STATUS_LABEL[check.status]}] ${check.title}: ${check.message}`);
      if (check.matched?.length) {
        lines.push(`   Matched: ${check.matched.map((text) => `“${text}”`).join(", ")}`);
      }
    });
  }
  lines.push("", `Free tool: ${absoluteUrl("/tools/free-on-page-seo-audit-tool")}`);
  return lines.join("\n");
}
