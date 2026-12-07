// Mentioned: how often AI answers name the site, from DataForSEO's LLM
// Mentions data (Google's AI answers, and ChatGPT for the United States in
// English). Google Analytics only sees the people who click; this counts the
// answers that cite the site or name the brand whether anyone clicks or not.
// Pro and above, paid from the account's monthly data budget (about $0.30 a
// check), refreshed monthly once the user has run it, and by hand once a week.
// Server only.
import { exec, first, rows } from "./db.server";
import * as dfs from "./dataforseo.server";
import { planFor, type PlanId } from "../plans";

// Every 90 days from 5 December 2026 (was 30): AI answers now tracks citations weekly.
export const MENTIONS_REFRESH_DAYS = 90;
export const MENTIONS_MANUAL_DAYS = 30;
/** Three requests at $0.10 plus up to 10 rows each. */
const ESTIMATE = 0.35;

export function mentionsAvailable(plan: PlanId): boolean {
  return planFor(plan).limits.competitorKeywordsPerSite > 0;
}

export type MentionCount = {
  mentions: number;
  /** Monthly AI search volume of the questions in which the site was mentioned. */
  aiSearchVolume: number | null;
  /** Sources the answers cite most, when the site is mentioned. */
  sources: Array<{ domain: string; mentions: number }>;
};

export type AiMentions = {
  checkedOn: string;
  country: string;
  /** Answers in Google's AI features that cite or list the site. */
  googleSite: MentionCount | null;
  /** ChatGPT answers that cite the site (United States, English). */
  chatgptSite: MentionCount | null;
  /** Google AI answers that name the brand in the text. */
  googleBrand: MentionCount | null;
  brand: string;
};

type Group = { key?: string; mentions?: number; ai_search_volume?: number | null };

function parse(result: unknown): MentionCount | null {
  const total = (result as { total?: Record<string, Group[] | null> } | undefined)?.total;
  if (!total) return null;
  const platform = total["platform"]?.[0];
  const mentions = Number(platform?.mentions ?? total["location"]?.[0]?.mentions ?? 0);
  return {
    mentions,
    aiSearchVolume:
      typeof platform?.ai_search_volume === "number" ? platform.ai_search_volume : null,
    sources: (total["sources_domain"] ?? [])
      .filter((s) => s.key)
      .slice(0, 10)
      .map((s) => ({ domain: String(s.key), mentions: Number(s.mentions ?? 0) })),
  };
}

const COUNTRY_NAMES: Record<number, string> = {
  2840: "United States",
  2826: "United Kingdom",
  2710: "South Africa",
  2036: "Australia",
  2124: "Canada",
};

function brandOf(url: string, terms: string | null): string {
  const first = (terms ?? "")
    .split(/[,\n]/)
    .map((t) => t.trim())
    .find((t) => t.length >= 3);
  if (first) return first.slice(0, 80);
  const host =
    url
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0] ?? url;
  return host.split(".")[0] ?? host;
}

async function call(
  userId: number,
  body: Record<string, unknown>,
  f: typeof fetch,
): Promise<MentionCount | null> {
  const { cost, tasks } = await dfs.dfs(
    "/ai_optimization/llm_mentions/aggregated_metrics/live",
    [body],
    f,
  );
  await dfs.recordSpend(userId, cost, "ai_mentions");
  const task = tasks[0];
  if (!task || task.status_code !== 20000) return null;
  return parse(task.result?.[0]);
}

/** Checks the site's mentions now and stores them. */
export async function checkMentions(
  user: { id: number; plan: PlanId },
  siteId: number,
  f: typeof fetch = fetch,
): Promise<AiMentions> {
  if (!mentionsAvailable(user.plan)) throw new dfs.DfsError("AI mentions are on Pro and above.");
  const site = await first<{ url: string; brand_terms: string | null }>(
    "SELECT url, brand_terms FROM sites WHERE id = ? AND user_id = ?",
    [siteId, user.id],
  );
  if (!site) throw new dfs.DfsError("Add a site first.");
  const { monthlyBudget } = await import("./matrix.server");
  await dfs.checkBudget(user.id, monthlyBudget(user.plan), ESTIMATE, "ai_mentions");
  const domain = site.url
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0]!;
  const brand = brandOf(site.url, site.brand_terms);
  const { cpcLocation } = await import("./gap-cpc.server");
  let location = (await cpcLocation(siteId)) ?? 2840;
  const site_target = [{ domain, include_subdomains: true }];
  let googleSite: MentionCount | null;
  try {
    googleSite = await call(
      user.id,
      { target: site_target, platform: "google", location_code: location, language_code: "en" },
      f,
    );
  } catch (error) {
    // Not every country has data; the United States always does.
    if (location === 2840) throw error;
    location = 2840;
    googleSite = await call(
      user.id,
      { target: site_target, platform: "google", location_code: location, language_code: "en" },
      f,
    );
  }
  const chatgptSite = await call(
    user.id,
    { target: site_target, platform: "chat_gpt", location_code: 2840, language_code: "en" },
    f,
  ).catch(() => null);
  const googleBrand = await call(
    user.id,
    {
      target: [{ keyword: brand, search_scope: ["answer"], match_type: "word_match" }],
      platform: "google",
      location_code: location,
      language_code: "en",
    },
    f,
  ).catch(() => null);
  const data: AiMentions = {
    checkedOn: new Date().toISOString().slice(0, 10),
    country: COUNTRY_NAMES[location] ?? String(location),
    googleSite,
    chatgptSite,
    googleBrand,
    brand,
  };
  await exec("INSERT INTO ai_mentions (site_id, data, fetched_at) VALUES (?, ?, UTC_TIMESTAMP())", [
    siteId,
    JSON.stringify(data),
  ]);
  return data;
}

export type StoredMentions = {
  current: AiMentions;
  previous: AiMentions | null;
  fetchedAt: string;
};

export async function latestMentions(siteId: number): Promise<StoredMentions | null> {
  const list = await rows<{ data: string; fetched_at: Date | string }>(
    "SELECT data, fetched_at FROM ai_mentions WHERE site_id = ? ORDER BY id DESC LIMIT 2",
    [siteId],
  );
  if (!list[0]) return null;
  try {
    return {
      current: JSON.parse(list[0].data) as AiMentions,
      previous: list[1] ? (JSON.parse(list[1].data) as AiMentions) : null,
      fetchedAt: new Date(list[0].fetched_at).toISOString(),
    };
  } catch {
    return null;
  }
}

export async function canCheckNow(siteId: number): Promise<boolean> {
  const row = await first<{ fetched_at: Date | string }>(
    "SELECT fetched_at FROM ai_mentions WHERE site_id = ? ORDER BY id DESC LIMIT 1",
    [siteId],
  );
  return (
    !row || Date.now() - new Date(row.fetched_at).getTime() >= MENTIONS_MANUAL_DAYS * 86_400_000
  );
}

/** Monthly refresh for sites whose owner has checked mentions before. */
export async function refreshDue(batch = 10, f: typeof fetch = fetch): Promise<void> {
  if (!dfs.dfsConfigured()) return;
  const due = await rows<{ site_id: number; user_id: number; plan: string }>(
    `SELECT m.site_id, s.user_id, u.plan FROM ai_mentions m
       JOIN sites s ON s.id = m.site_id JOIN users u ON u.id = s.user_id
      GROUP BY m.site_id, s.user_id, u.plan
     HAVING MAX(m.fetched_at) < UTC_TIMESTAMP() - INTERVAL ? DAY
      ORDER BY MAX(m.fetched_at) LIMIT ?`,
    [MENTIONS_REFRESH_DAYS, batch],
  );
  for (const d of due) {
    const plan = planFor(d.plan).id;
    if (!mentionsAvailable(plan)) continue;
    await checkMentions({ id: Number(d.user_id), plan }, Number(d.site_id), f).catch((error) => {
      if (!(error instanceof dfs.DfsError)) console.error("AI mentions refresh failed:", error);
    });
  }
  await exec("DELETE FROM ai_mentions WHERE fetched_at < UTC_TIMESTAMP() - INTERVAL 24 MONTH");
}
