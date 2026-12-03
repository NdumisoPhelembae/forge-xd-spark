// Content briefs: for one search, read the pages ranking now (top 5, from the
// weekly search check or a new standard queue check, never live) and build a
// brief to write or update a page to (src/lib/content-brief.ts). Paid plans,
// counted monthly. A brief for a search with no recent check waits a few
// minutes for the queue, then builds on the next read or the hourly job.
// Server only.
import { exec, first, rows } from "./db.server";
import { planFor, type PlanId } from "../plans";
import { COUNTRIES, type Device } from "../matrix";
import { buildBrief, readPage, type ContentBrief, type RankingPage } from "../content-brief";
import { fetchPublicPage } from "../page-fetch.server";

export class BriefError extends Error {}

/** Briefs a month: each can buy a search check and reads five pages. */
export function briefsPerMonth(plan: PlanId): number {
  if (plan === "free") return 0;
  if (plan === "starter") return 10;
  if (plan === "pro") return 30;
  return 100;
}

const PAGES = 5;
const FRESH_DAYS = 14;

export type StoredBrief = {
  id: number;
  keyword: string;
  status: "waiting" | "ready" | "failed";
  error: string | null;
  brief: ContentBrief | null;
  updatedAt: string;
  /** The content calendar item planned from this brief, if any. */
  calendarId: number | null;
};

type Row = {
  id: number;
  user_id: number;
  site_id: number;
  keyword: string;
  location: number;
  device: string;
  status: string;
  data: string | null;
  error: string | null;
  updated_at: Date | string;
  calendar_id?: number | null;
};

const toStored = (r: Row): StoredBrief => {
  let brief: ContentBrief | null = null;
  try {
    brief = r.data ? (JSON.parse(r.data) as ContentBrief) : null;
  } catch {
    brief = null;
  }
  return {
    id: Number(r.id),
    keyword: r.keyword,
    status: r.status as StoredBrief["status"],
    error: r.error,
    brief,
    updatedAt: new Date(r.updated_at).toISOString(),
    calendarId: r.calendar_id ? Number(r.calendar_id) : null,
  };
};

async function placeFor(siteId: number): Promise<{ location: number; device: Device }> {
  const { cpcLocation } = await import("./gap-cpc.server");
  const m = await first<{ location: number; device: string }>(
    "SELECT location, device FROM matrix_settings WHERE site_id = ?",
    [siteId],
  );
  return {
    location: (await cpcLocation(siteId)) ?? m?.location ?? 2840,
    device: m?.device === "desktop" ? "desktop" : "mobile",
  };
}

const host = (url: string) =>
  url
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0]!
    .toLowerCase();

/** Builds a brief from a stored search result. Returns false when there is none yet. */
async function build(row: Row, fetchPage = fetchPublicPage): Promise<boolean> {
  const dfs = await import("./dataforseo.server");
  const serp = await dfs.freshSerp(row.keyword, row.location, row.device as Device, FRESH_DAYS);
  if (!serp) return false;
  const site = await first<{ url: string }>("SELECT url FROM sites WHERE id = ?", [row.site_id]);
  const own = host(site?.url ?? "");
  const mine = serp.items.find((i) => host(i.domain) === own || host(i.url) === own);
  const others = serp.items.filter((i) => i !== mine).slice(0, PAGES);
  const pages: RankingPage[] = [];
  for (const item of others) {
    const page = await fetchPage(item.url, { checkOgImage: false }).catch(() => null);
    if (!page?.ok) continue;
    const read = readPage(page.html);
    pages.push({
      rank: item.rank,
      url: item.url,
      domain: item.domain,
      title: read.title || item.title,
      headings: read.headings,
      wordCount: read.wordCount,
    });
  }
  // Link ideas from the Opportunities quick wins, when this search is one.
  const { latestTrends } = await import("./gsc-trends.server");
  const win = (await latestTrends(Number(row.site_id)))?.trends.quickWins.find(
    (w) => w.query.toLowerCase() === row.keyword.toLowerCase(),
  );
  const brief = buildBrief({
    keyword: row.keyword,
    country: COUNTRIES.find((c) => c.code === Number(row.location))?.name ?? String(row.location),
    pages,
    features: serp.features,
    yourPage: mine
      ? { url: mine.url, position: mine.rank }
      : win?.page
        ? { url: win.page, position: win.position }
        : null,
    links: (win?.links ?? []).map((l) => ({ from: l.from, title: l.title })),
  });
  if (!pages.length)
    await exec(
      "UPDATE content_briefs SET status = 'failed', error = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?",
      ["None of the ranking pages could be read. Try again later.", row.id],
    );
  else
    await exec(
      "UPDATE content_briefs SET status = 'ready', data = ?, error = NULL, updated_at = UTC_TIMESTAMP() WHERE id = ?",
      [JSON.stringify(brief), row.id],
    );
  return true;
}

/** Starts a brief: builds now when the search was checked recently, otherwise queues the check. */
export async function requestBrief(
  user: { id: number; plan: PlanId },
  siteId: number,
  keyword: string,
  f: typeof fetch = fetch,
  fetchPage = fetchPublicPage,
): Promise<StoredBrief> {
  const k = keyword.trim().toLowerCase().slice(0, 200);
  if (k.length < 2) throw new BriefError("Choose a search first.");
  const limit = briefsPerMonth(user.plan);
  if (!limit) throw new BriefError("Content briefs are on paid plans.");
  const existing = await first<Row>(
    "SELECT * FROM content_briefs WHERE site_id = ? AND keyword = ?",
    [siteId, k],
  );
  if (existing?.status === "waiting") return toStored(existing);
  const { consume, refund } = await import("./usage.server");
  if (!(await consume(user.id, "brief", limit)).allowed)
    throw new BriefError(
      `Your plan includes ${limit} briefs a month. More are available on the 1st.`,
    );
  const { location, device } = await placeFor(siteId);
  await exec(
    `INSERT INTO content_briefs (user_id, site_id, keyword, location, device, status, data, error, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'waiting', NULL, NULL, UTC_TIMESTAMP(), UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE status = 'waiting', data = NULL, error = NULL, location = VALUES(location),
       device = VALUES(device), updated_at = UTC_TIMESTAMP()`,
    [user.id, siteId, k, location, device],
  );
  const row = (await first<Row>("SELECT * FROM content_briefs WHERE site_id = ? AND keyword = ?", [
    siteId,
    k,
  ]))!;
  if (await build(row, fetchPage))
    return toStored((await first<Row>("SELECT * FROM content_briefs WHERE id = ?", [row.id]))!);
  try {
    const dfs = await import("./dataforseo.server");
    const { monthlyBudget } = await import("./matrix.server");
    await dfs.requestSerps(user.id, monthlyBudget(user.plan), [k], location, device, f);
  } catch (error) {
    await refund(user.id, "brief");
    await exec("DELETE FROM content_briefs WHERE id = ?", [row.id]);
    throw error instanceof Error && error.constructor.name === "DfsError"
      ? new BriefError(error.message)
      : error;
  }
  return toStored(row);
}

/** Builds briefs whose search check has arrived; called on read and by the hourly job. */
export async function finishWaiting(siteId?: number, fetchPage = fetchPublicPage): Promise<void> {
  const list = await rows<Row>(
    `SELECT * FROM content_briefs WHERE status = 'waiting' ${siteId ? "AND site_id = ?" : ""} LIMIT 20`,
    siteId ? [siteId] : [],
  );
  for (const row of list) {
    const done = await build(row, fetchPage).catch(() => false);
    // Give up after a day: the search check did not come back.
    if (!done && Date.now() - new Date(row.updated_at).getTime() > 86_400_000)
      await exec(
        "UPDATE content_briefs SET status = 'failed', error = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?",
        ["The search check did not come back. Try again.", row.id],
      );
  }
}

export async function briefsFor(siteId: number): Promise<StoredBrief[]> {
  await finishWaiting(siteId).catch(() => undefined);
  const list = await rows<Row>(
    `SELECT b.*, (SELECT MIN(c.id) FROM calendar_items c
        WHERE c.site_id = b.site_id AND c.focus_keyword = b.keyword) AS calendar_id
      FROM content_briefs b WHERE b.site_id = ? ORDER BY b.updated_at DESC LIMIT 20`,
    [siteId],
  );
  return list.map(toStored);
}

export async function deleteBrief(siteId: number, id: number): Promise<void> {
  await exec("DELETE FROM content_briefs WHERE id = ? AND site_id = ?", [id, siteId]);
}

/** Put a ready brief on the content calendar as an idea, with its keyword, intent and angle. */
export async function briefToCalendar(
  user: { id: number; plan: import("../plans").PlanId },
  siteId: number,
  id: number,
): Promise<number> {
  const row = await first<Row>(
    `SELECT b.*, (SELECT MIN(c.id) FROM calendar_items c
        WHERE c.site_id = b.site_id AND c.focus_keyword = b.keyword) AS calendar_id
      FROM content_briefs b WHERE b.id = ? AND b.site_id = ?`,
    [id, siteId],
  );
  const stored = row ? toStored(row) : null;
  if (!stored?.brief) throw new BriefError("That brief is not ready yet.");
  if (stored.calendarId) return stored.calendarId;
  const b = stored.brief;
  const { addCalendar } = await import("./gaps.server");
  const headline = b.yourPage
    ? `Update ${b.yourPage.url.replace(/^https?:\/\/[^/]+/, "") || "/"} for ${b.keyword}`
    : b.keyword.charAt(0).toUpperCase() + b.keyword.slice(1);
  const cover = b.unanswered.length
    ? `Answer what the top pages skip: ${b.unanswered.slice(0, 2).join(" ")}`
    : b.mustCover.length
      ? `Cover ${b.mustCover.slice(0, 3).join(", ")}`
      : "";
  return addCalendar(user, {
    headline,
    contentType: b.intent === "Transactional" ? "Transactional" : "Informational",
    source: "Keyword research",
    focusKeyword: b.keyword,
    format: "Long-form blog",
    priority: b.yourPage ? "Quick win" : "Long-term",
    status: "Idea",
    angle: cover.slice(0, 500),
    url: b.yourPage?.url ?? "",
  });
}
