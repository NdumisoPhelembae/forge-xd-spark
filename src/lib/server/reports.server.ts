// Sites and Visibility Gap reports for SEO Intelligence. Server only.
import type { CpcState } from "./gap-cpc.server";
import type { CpcMap } from "../visibility-gap";
import { exec, first, rows } from "./db.server";
import { memberActor } from "./request-context.server";
import { activeSiteId, keptWithinLimit, setActiveSite } from "./sites.server";
import { planFor, type PlanId } from "../plans";
import {
  analyse,
  DEFAULT_MIN_IMPRESSIONS,
  MAX_ROWS,
  brandFromUrl,
  cleanRow,
  parseBrandTerms,
  type GapSettings,
  type QueryRow,
} from "../visibility-gap";

export const GAP_KIND = "visibility_gap";

export type SiteInfo = { id: number; url: string; brandTerms: string };

export type StoredGapReport = {
  id: number;
  site: SiteInfo;
  source: "csv" | "search_console";
  settings: GapSettings;
  rows: QueryRow[];
  createdAt: string;
  /** Google Ads cost per click by lower case keyword (paid plans, top 10 keywords), added when the report is served. */
  cpcs?: CpcMap;
  /** Automatic cost per click status for the report's site (paid plans). */
  cpc?: CpcState;
  /** The previous Google Ads price for top keywords whose price changed at the last check. */
  cpcsBefore?: Record<string, { cpc: number; on: string }>;
  /** What Google shows on the top keywords (paid plans): AI Overview and sources, snippet, ads. */
  serp?: import("../visibility-gap").SerpMap;
  /** When Google was last checked for the top keywords. Sent to ForgeXD admins only. */
  lastCheck?: import("../last-check").LastCheck;
  /** Missed clicks priced in leads, when Google Analytics is connected for the site. */
  leads?: import("../missed-leads").MissedLeads;
};

export class ReportError extends Error {}

/** Normalises what a user types as their site into a bare host, e.g. example.com. */
export function normaliseSiteUrl(input: string): string {
  const host = input
    .trim()
    .toLowerCase()
    .replace(/^sc-domain:/, "")
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#]/)[0]
    ?.replace(/:\d+$/, "");
  if (!host || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) || host.length > 253) {
    throw new ReportError("Enter your website address, for example example.com.");
  }
  return host;
}

export function cleanSettings(input: unknown, siteUrl: string): GapSettings {
  const s = (input ?? {}) as Record<string, unknown>;
  const typed = typeof s["brandTerms"] === "string" ? s["brandTerms"] : "";
  // The user's own spelling wins; the domain name is added when it is new.
  const terms = parseBrandTerms(`${typed}, ${brandFromUrl(siteUrl)}`);
  const cpc = typeof s["cpc"] === "number" && Number.isFinite(s["cpc"]) ? s["cpc"] : 0;
  const months = typeof s["months"] === "number" && Number.isFinite(s["months"]) ? s["months"] : 3;
  return {
    brandTerms: terms.slice(0, 20),
    cpc: Math.min(1000, Math.max(0, Math.round(cpc * 100) / 100)),
    months: Math.min(16, Math.max(0.25, months)),
    minImpressions:
      typeof s["minImpressions"] === "number" && Number.isFinite(s["minImpressions"])
        ? Math.max(0, Math.min(100_000, Math.round(s["minImpressions"])))
        : DEFAULT_MIN_IMPRESSIONS,
    ...(typeof s["totalQueries"] === "number" && Number.isFinite(s["totalQueries"])
      ? { totalQueries: Math.max(0, Math.min(1_000_000, Math.round(s["totalQueries"]))) }
      : {}),
  };
}

type SiteRow = { id: number; url: string; brand_terms: string | null };

export async function siteForUpload(userId: number, plan: PlanId, url: string): Promise<SiteInfo> {
  const existing = await first<SiteRow>(
    "SELECT id, url, brand_terms FROM sites WHERE user_id = ? AND url = ?",
    [userId, url],
  );
  if (existing) return { id: Number(existing.id), url, brandTerms: existing.brand_terms ?? "" };
  const owned = await rows<SiteRow>(
    "SELECT id, url, brand_terms FROM sites WHERE user_id = ? ORDER BY id",
    [userId],
  );
  const { siteLimit } = await import("./addons.server");
  const limit = await siteLimit(userId, plan);
  if (owned.length >= limit) {
    if (limit === 1 && owned[0]) {
      // One site plans switch their site instead of adding a second one. Removing the old
      // site takes every table keyed to it (reports, saved Search Console history, audits,
      // Google update results and the rest cascade), so nothing from it shows on the new one.
      await exec("DELETE FROM sites WHERE id = ? AND user_id = ?", [owned[0].id, userId]);
      const created = await exec("INSERT INTO sites (user_id, url) VALUES (?, ?)", [userId, url]);
      if (!(await keptWithinLimit(userId, Number(created.insertId), limit)))
        throw new ReportError(`Your plan includes 1 site. Please try again.`);
      await exec("UPDATE users SET active_site_id = ? WHERE id = ?", [created.insertId, userId]);
      return { id: Number(created.insertId), url, brandTerms: "" };
    }
    throw new ReportError(
      `Your plan includes ${limit} sites. Remove one or upgrade to add ${url}.`,
    );
  }
  const result = await exec("INSERT INTO sites (user_id, url) VALUES (?, ?)", [userId, url]);
  if (!(await keptWithinLimit(userId, Number(result.insertId), limit)))
    throw new ReportError(
      `Your plan includes ${limit} sites. Remove one or upgrade to add ${url}.`,
    );
  return { id: Number(result.insertId), url, brandTerms: "" };
}

/** Saves an uploaded Visibility Gap export. Free keeps the latest report only. */
export async function saveGapReport(
  userId: number,
  plan: PlanId,
  input: { siteUrl: unknown; settings: unknown; rows: unknown },
  source: "csv" | "search_console" = "csv",
): Promise<number> {
  const url = normaliseSiteUrl(typeof input.siteUrl === "string" ? input.siteUrl : "");
  if (!Array.isArray(input.rows)) throw new ReportError("No rows were uploaded.");
  const clean = input.rows
    .slice(0, MAX_ROWS)
    .map(cleanRow)
    .filter((row): row is QueryRow => row !== null);
  if (!clean.length) throw new ReportError("We could not find any queries in that file.");
  const settings = cleanSettings(input.settings, url);
  const site = await siteForUpload(userId, plan, url);
  await exec("UPDATE sites SET brand_terms = ? WHERE id = ?", [
    settings.brandTerms.join(", "),
    site.id,
  ]);
  const result = await exec(
    "INSERT INTO reports (user_id, site_id, kind, source, settings, data) VALUES (?, ?, ?, ?, ?, ?)",
    [userId, site.id, GAP_KIND, source, JSON.stringify(settings), JSON.stringify(clean)],
  );
  const id = Number(result.insertId);
  await setActiveSite(userId, Number(site.id));
  if (planFor(plan).limits.historyMonths === "latest") {
    await exec("DELETE FROM reports WHERE user_id = ? AND kind = ? AND id <> ?", [
      userId,
      GAP_KIND,
      id,
    ]);
  }
  return id;
}

/** Changes brand terms, CPC or months on the latest report without a new upload. */
export async function updateGapSettings(userId: number, settingsInput: unknown): Promise<void> {
  const latest = await latestGapReport(userId);
  if (!latest) throw new ReportError("Upload an export first.");
  const settings = cleanSettings(settingsInput, latest.site.url);
  // The query total comes from the source, never from the form.
  if (latest.settings.totalQueries !== undefined) {
    settings.totalQueries = latest.settings.totalQueries;
  } else delete settings.totalQueries;
  await exec("UPDATE reports SET settings = ? WHERE id = ? AND user_id = ?", [
    JSON.stringify(settings),
    latest.id,
    userId,
  ]);
  await exec("UPDATE sites SET brand_terms = ? WHERE id = ? AND user_id = ?", [
    settings.brandTerms.join(", "),
    latest.site.id,
    userId,
  ]);
}

type ReportRow = {
  id: number;
  source: string;
  settings: unknown;
  data: string;
  created_at: Date | string;
  site_id: number;
  url: string;
  brand_terms: string | null;
};

function parseJson<T>(value: unknown, fallback: T): T {
  if (value && typeof value === "object") return value as T;
  if (typeof value !== "string") return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function toReport(row: ReportRow): StoredGapReport {
  const site = { id: Number(row.site_id), url: row.url, brandTerms: row.brand_terms ?? "" };
  return {
    id: Number(row.id),
    site,
    source: row.source === "search_console" ? "search_console" : "csv",
    settings: cleanSettings(
      (() => {
        const s = parseJson<Record<string, unknown>>(row.settings, {});
        return {
          ...s,
          brandTerms: Array.isArray(s["brandTerms"]) ? s["brandTerms"].join(", ") : "",
        };
      })(),
      row.url,
    ),
    rows: parseJson<unknown[]>(row.data, [])
      .map(cleanRow)
      .filter((r): r is QueryRow => r !== null),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

const REPORT_COLUMNS = `r.id, r.source, r.settings, r.data, r.created_at, s.id AS site_id, s.url, s.brand_terms
       FROM reports r JOIN sites s ON s.id = r.site_id`;

/** The newest Visibility Gap report for a site, the active site by default. */
export async function latestGapReport(
  userId: number,
  siteId?: number | null,
): Promise<StoredGapReport | null> {
  const site = siteId ?? (await activeSiteId(userId));
  if (!site) return null;
  const row = await first<ReportRow>(
    `SELECT ${REPORT_COLUMNS}
      WHERE r.user_id = ? AND r.kind = ? AND r.site_id = ?
      ORDER BY r.created_at DESC, r.id DESC LIMIT 1`,
    [userId, GAP_KIND, site],
  );
  return row ? toReport(row) : null;
}

/** The newest Visibility Gap report from before a date, for week on week comparisons. */
export async function gapReportBefore(
  userId: number,
  siteId: number,
  before: Date,
): Promise<StoredGapReport | null> {
  const row = await first<ReportRow>(
    `SELECT ${REPORT_COLUMNS}
      WHERE r.user_id = ? AND r.kind = ? AND r.site_id = ? AND r.created_at < ?
      ORDER BY r.created_at DESC, r.id DESC LIMIT 1`,
    [userId, GAP_KIND, siteId, before],
  );
  return row ? toReport(row) : null;
}

/** One past report, only if it belongs to the user and, for a client, to a site shared with them. */
export async function gapReportById(userId: number, id: number): Promise<StoredGapReport | null> {
  const row = await first<ReportRow>(
    `SELECT ${REPORT_COLUMNS} WHERE r.user_id = ? AND r.kind = ? AND r.id = ?`,
    [userId, GAP_KIND, id],
  );
  if (!row) return null;
  const allowed = memberActor(userId)?.allowedSites;
  if (allowed && !allowed.includes(Number(row.site_id))) return null;
  return toReport(row);
}

export type HistoryPoint = {
  id: number;
  createdAt: string;
  source: "csv" | "search_console";
  missedClicksPerMonth: number;
  adValuePerMonth: number;
  keywordsToFix: number;
};

/** Every kept report for the user's current site, newest first, with its headline numbers. */
export async function gapHistory(
  userId: number,
  plan: PlanId = "free",
  limit = 80,
): Promise<HistoryPoint[]> {
  const latest = await latestGapReport(userId);
  if (!latest) return [];
  const list = await rows<ReportRow>(
    `SELECT ${REPORT_COLUMNS}
      WHERE r.user_id = ? AND r.kind = ? AND r.site_id = ?
      ORDER BY r.created_at DESC, r.id DESC LIMIT ?`,
    [userId, GAP_KIND, latest.site.id, limit],
  );
  const { cpcMap } = await import("./gap-cpc.server");
  const points: HistoryPoint[] = [];
  for (const row of list) {
    const report = toReport(row);
    const a = analyse(report.rows, report.settings, await cpcMap(report, plan));
    points.push({
      id: report.id,
      createdAt: report.createdAt,
      source: report.source,
      missedClicksPerMonth: a.missedClicksPerMonth,
      adValuePerMonth: a.adValuePerMonth,
      keywordsToFix: a.nonBranded.underperforming.length,
    });
  }
  return points;
}
