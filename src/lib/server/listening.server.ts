// Social listening (logic: src/lib/listening.ts). SOP-002 automated:
// - Monday: web mentions of the brand and each tracked competitor (weekly).
// - Wednesday: forum questions on the site's core topics, minus ones the site
//   already covers, logged as Gaps with suggested pain and volume (weekly).
// - Monthly: the tone overview, and reviews from Google, Trustpilot,
//   Tripadvisor, the App Store and Google Play.
// Mentions and tone are Live only (no queue exists; approved by Ndumiso, 4
// December 2026). Reviews use the standard queue. Pro and above. Server only.
import { exec, first, rows } from "./db.server";
import * as dfs from "./dataforseo.server";
import { activeSiteId } from "./sites.server";
import { listeningSites, planFor, type PlanId } from "../plans";
import { siteHost, weekOf } from "../ai-answers";
import { brandFromUrl, parseBrandTerms } from "../visibility-gap";
import {
  cleanProfile,
  isLow,
  isQuestion,
  listeningAvailable,
  MAX_COMPETITORS,
  MAX_TOPICS,
  parseMentions,
  parseReviews,
  parseToneSplit,
  REVIEW_DEPTH,
  REVIEW_SOURCES,
  since,
  SOURCE_NAME,
  suggestPain,
  suggestVolume,
  type Mention,
  type MentionKind,
  type ReviewSource,
  type ToneSplit,
} from "../listening";

export class ListeningError extends Error {}

type User = { id: number; plan: PlanId };
type SiteRow = { id: number; user_id: number; url: string; plan: string };

/** Subject "you" is the site itself; competitors are their domains. */
export const YOU = "you";

export type Profiles = Record<string, Partial<Record<ReviewSource, string>>>;
export type Settings = { topics: string[]; profiles: Profiles };

const SEARCH_COST = 0.03;
const TONE_COST = 0.024;
const REVIEW_COST = 0.01;
const AUTO_LOG = { brand: 20, competitor: 5, questions: 15 };

const isoDay = (offset = 0) =>
  new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
const month = () => new Date().toISOString().slice(0, 7);

async function siteRow(siteId: number): Promise<SiteRow | null> {
  return first<SiteRow>(
    "SELECT s.id, s.user_id, s.url, u.plan FROM sites s JOIN users u ON u.id = s.user_id WHERE s.id = ?",
    [siteId],
  );
}

export async function settingsFor(siteId: number): Promise<Settings | null> {
  const r = await first<{ topics: string; profiles: string }>(
    "SELECT topics, profiles FROM listening_settings WHERE site_id = ?",
    [siteId],
  );
  if (!r) return null;
  try {
    return {
      topics: JSON.parse(r.topics) as string[],
      profiles: JSON.parse(r.profiles) as Profiles,
    };
  } catch {
    return { topics: [], profiles: {} };
  }
}

async function competitorsOf(siteId: number): Promise<string[]> {
  const row = await first<{ competitors: string }>(
    "SELECT competitors FROM matrix_settings WHERE site_id = ?",
    [siteId],
  );
  try {
    return row
      ? (JSON.parse(row.competitors) as string[]).map(siteHost).slice(0, MAX_COMPETITORS)
      : [];
  } catch {
    return [];
  }
}

async function brandTerms(userId: number, siteId: number, url: string): Promise<string[]> {
  const { latestGapReport } = await import("./reports.server");
  const report = await latestGapReport(userId, siteId).catch(() => null);
  if (report && report.site.id === siteId && report.settings.brandTerms.length)
    return report.settings.brandTerms;
  return parseBrandTerms(brandFromUrl(url));
}

/** The name searched for a subject: the first brand term, or a competitor's main word. */
async function nameFor(site: SiteRow, subject: string): Promise<string> {
  if (subject === YOU)
    return (await brandTerms(site.user_id, site.id, site.url))[0] ?? brandFromUrl(site.url);
  return brandFromUrl(subject);
}

async function ran(siteId: number, kind: string, period: string): Promise<boolean> {
  return Boolean(
    await first("SELECT 1 FROM listening_runs WHERE site_id = ? AND kind = ? AND period = ?", [
      siteId,
      kind,
      period,
    ]),
  );
}
async function markRan(siteId: number, kind: string, period: string): Promise<void> {
  await exec(
    "INSERT IGNORE INTO listening_runs (site_id, kind, period, ran_at) VALUES (?, ?, ?, UTC_TIMESTAMP())",
    [siteId, kind, period],
  );
}

async function live(
  site: SiteRow,
  path: string,
  body: unknown,
  estimate: number,
  f: typeof fetch,
): Promise<unknown> {
  const plan = planFor(site.plan).id;
  const { monthlyBudget } = await import("./matrix.server");
  await dfs.checkBudget(site.user_id, monthlyBudget(plan), estimate, "content");
  const { cost, tasks } = await dfs.dfs(path, [body], f);
  await dfs.recordSpend(site.user_id, cost, "content");
  const t = tasks[0];
  if (!t || t.status_code !== 20000) {
    console.error("Listening data refused:", t?.status_code, t?.status_message);
    throw new ListeningError(dfs.publicDfsMessage(200, t?.status_code));
  }
  return t.result?.[0] ?? null;
}

const PLATFORM: Record<string, string> = {
  "message-boards": "Forum",
  news: "News",
  blogs: "Blog",
  ecommerce: "Shop",
  organization: "Organisation site",
};

async function storeMention(
  siteId: number,
  kind: MentionKind,
  subject: string,
  m: Mention,
): Promise<boolean> {
  const r = await exec(
    `INSERT IGNORE INTO listening_mentions
      (site_id, kind, subject, url, domain, title, snippet, page_type, tone, emotions, published, found_on)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_DATE())`,
    [
      siteId,
      kind,
      subject,
      m.url,
      m.domain,
      m.title,
      m.snippet,
      m.pageType,
      m.tone,
      m.emotions.join(","),
      m.published,
    ],
  );
  return r.affectedRows === 1;
}

async function linkLog(siteId: number, url: string, logId: number): Promise<void> {
  await exec("UPDATE listening_mentions SET log_id = ? WHERE site_id = ? AND url = ?", [
    logId,
    siteId,
    url,
  ]);
}

// ---------- seats: sites with social listening on (Pro 1, Agency 5) ----------

/** The account's sites with social listening on, oldest first. */
async function enabledSites(userId: number): Promise<number[]> {
  return (
    await rows<{ site_id: number }>(
      `SELECT l.site_id FROM listening_settings l JOIN sites s ON s.id = l.site_id
        WHERE s.user_id = ? AND l.enabled = 1 ORDER BY l.site_id`,
      [userId],
    )
  ).map((r) => Number(r.site_id));
}

/**
 * Whether this site's checks may run: on, and within the plan's seats. After a
 * downgrade, the oldest sites keep running and the rest pause until switched.
 */
async function seated(site: SiteRow): Promise<boolean> {
  const on = await enabledSites(site.user_id);
  const limit = listeningSites(planFor(site.plan).id);
  return on.slice(0, limit).includes(Number(site.id));
}

export async function setListening(user: User, on: boolean): Promise<void> {
  const limit = listeningSites(planFor(user.plan).id);
  if (!limit) throw new ListeningError("Social listening is on Pro and above.");
  const siteId = await activeSiteId(user.id);
  if (!siteId) throw new ListeningError("Add a site first.");
  if (on) {
    const used = (await enabledSites(user.id)).filter((id) => id !== siteId);
    if (used.length >= limit)
      throw new ListeningError(
        `Your plan includes social listening on ${limit} site${limit === 1 ? "" : "s"}. Switch it off on another site first.`,
      );
  }
  await exec(
    `INSERT INTO listening_settings (site_id, topics, profiles, updated_at, enabled)
      VALUES (?, '[]', '{}', UTC_TIMESTAMP(), ?)
      ON DUPLICATE KEY UPDATE enabled = VALUES(enabled)`,
    [siteId, on ? 1 : 0],
  );
  if (on) startFirst(siteId);
}

/** Monday: new web mentions of the brand and each competitor, logged as Brand or Competitor. */
export async function runMentions(siteId: number, f: typeof fetch = fetch): Promise<number> {
  const site = await siteRow(siteId);
  if (!site || !listeningAvailable(planFor(site.plan).id) || !(await seated(site))) return 0;
  const week = weekOf();
  if (await ran(siteId, "mentions", week)) return 0;
  const { addLogForSite } = await import("./gaps.server");
  const user = { id: site.user_id, plan: planFor(site.plan).id };
  const host = siteHost(site.url);
  let found = 0;
  for (const subject of [YOU, ...(await competitorsOf(siteId))]) {
    const name = await nameFor(site, subject);
    if (!name || name.length < 3) continue;
    const r = await live(
      site,
      "/content_analysis/search/live",
      { keyword: name, search_mode: "one_per_domain", limit: 100 },
      SEARCH_COST,
      f,
    );
    // A brand's own site is not a mention of it, and your site never counts as one.
    const skip = [host, ...(subject === YOU ? [] : [subject])];
    const fresh = since(parseMentions(r), isoDay(7)).filter(
      (m) => !skip.some((d) => m.domain === d || m.domain.endsWith(`.${d}`)),
    );
    // Negative mentions of you first: they shape what AI assistants say about you.
    fresh.sort((a, b) => Number(b.tone === "negative") - Number(a.tone === "negative"));
    let logged = 0;
    for (const m of fresh) {
      if (!(await storeMention(siteId, subject === YOU ? "brand" : "competitor", subject, m)))
        continue;
      found += 1;
      if (logged >= (subject === YOU ? AUTO_LOG.brand : AUTO_LOG.competitor)) continue;
      const entry = await addLogForSite(user, site, {
        type: subject === YOU ? "Brand" : "Competitor",
        platform: PLATFORM[m.pageType] ?? "Web",
        source: m.url,
        topic: m.title || m.domain,
        angle: [m.tone ? `Tone: ${m.tone}.` : "", m.snippet]
          .filter(Boolean)
          .join(" ")
          .slice(0, 500),
      }).catch(() => null);
      if (entry) {
        await linkLog(siteId, m.url, entry.id);
        logged += 1;
      }
    }
  }
  await markRan(siteId, "mentions", week);
  return found;
}

/** Wednesday: forum questions on the core topics the site does not cover yet, logged as Gaps. */
export async function runQuestions(siteId: number, f: typeof fetch = fetch): Promise<number> {
  const site = await siteRow(siteId);
  if (!site || !listeningAvailable(planFor(site.plan).id) || !(await seated(site))) return 0;
  const settings = await settingsFor(siteId);
  const topics = (settings?.topics ?? []).slice(0, MAX_TOPICS);
  const week = weekOf();
  if (!topics.length || (await ran(siteId, "questions", week))) return 0;
  const gaps = await import("./gaps.server");
  const user = { id: site.user_id, plan: planFor(site.plan).id };
  const { latestGapReport } = await import("./reports.server");
  const report = await latestGapReport(site.user_id, siteId).catch(() => null);
  const searches =
    report && report.site.id === siteId
      ? report.rows.map((r) => ({ query: r.query, impressions: r.impressions }))
      : [];
  const host = siteHost(site.url);
  let logged = 0;
  for (const topic of topics) {
    const r = await live(
      site,
      "/content_analysis/search/live",
      { keyword: topic, page_type: ["message-boards"], search_mode: "one_per_domain", limit: 100 },
      SEARCH_COST,
      f,
    );
    const questions = since(parseMentions(r), isoDay(7)).filter(
      (m) => isQuestion(m.title) && m.domain !== host,
    );
    for (const q of questions) {
      if (!(await storeMention(siteId, "question", topic, q))) continue;
      if (logged >= AUTO_LOG.questions) continue;
      // SOP-002 step 9: a question the site already covers is skipped.
      const covered = await gaps.coverageFor(user, site, q.title).catch(() => []);
      if (covered.length) continue;
      const recent = (
        await rows<{ title: string }>(
          "SELECT title FROM listening_mentions WHERE site_id = ? AND kind = 'question' AND found_on >= ?",
          [siteId, isoDay(30)],
        )
      ).map((x) => x.title);
      const entry = await gaps
        .addLogForSite(user, site, {
          type: "Gap",
          platform: "Forum",
          source: q.url,
          topic: q.title,
          angle: `Asked on ${q.domain}. ${q.snippet}`.slice(0, 500),
          volume: suggestVolume(q.title, searches),
          pain: suggestPain(q.title, recent),
        })
        .catch(() => null);
      if (entry) {
        await linkLog(siteId, q.url, entry.id);
        logged += 1;
      }
    }
  }
  await markRan(siteId, "questions", week);
  return logged;
}

/** Monthly: positive, neutral and negative split for the brand and each competitor. */
export async function runTone(siteId: number, f: typeof fetch = fetch): Promise<number> {
  const site = await siteRow(siteId);
  if (!site || !listeningAvailable(planFor(site.plan).id) || !(await seated(site))) return 0;
  const m = month();
  if (await ran(siteId, "tone", m)) return 0;
  let n = 0;
  for (const subject of [YOU, ...(await competitorsOf(siteId))]) {
    const name = await nameFor(site, subject);
    if (!name || name.length < 3) continue;
    const split = parseToneSplit(
      await live(
        site,
        "/content_analysis/sentiment_analysis/live",
        { keyword: name },
        TONE_COST,
        f,
      ),
    );
    if (!split) continue;
    await exec(
      `INSERT INTO listening_tone (site_id, subject, month, data) VALUES (?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE data = VALUES(data)`,
      [siteId, subject.slice(0, 150), m, JSON.stringify(split)],
    );
    n += 1;
  }
  await markRan(siteId, "tone", m);
  return n;
}

// ---------- reviews (standard queue) ----------

const REVIEW_PATH: Record<ReviewSource, string> = {
  google: "/business_data/google/reviews",
  trustpilot: "/business_data/trustpilot/reviews",
  tripadvisor: "/business_data/tripadvisor/reviews",
  app_store: "/app_data/apple/app_reviews",
  google_play: "/app_data/google/app_reviews",
};
const ADVANCED: Record<ReviewSource, boolean> = {
  google: false,
  trustpilot: false,
  tripadvisor: false,
  app_store: true,
  google_play: true,
};

function reviewBody(
  source: ReviewSource,
  value: string,
  location: number,
): Record<string, unknown> {
  const depth = REVIEW_DEPTH[source];
  switch (source) {
    case "google":
      return {
        keyword: value,
        location_code: location,
        language_code: "en",
        depth,
        sort_by: "newest",
      };
    case "trustpilot":
      return { domain: value, depth, sort_by: "recency" };
    case "tripadvisor":
      return { url_path: value, location_code: location, language_code: "en", depth };
    case "app_store":
      return {
        app_id: value,
        location_code: location,
        language_code: "en",
        depth,
        sort_by: "most_recent",
      };
    case "google_play":
      return {
        app_id: value,
        location_code: location,
        language_code: "en",
        depth,
        sort_by: "newest",
      };
  }
}

/** Monthly: posts a review task for every profile the site has set. */
export async function postReviews(siteId: number, f: typeof fetch = fetch): Promise<number> {
  const site = await siteRow(siteId);
  if (!site || !listeningAvailable(planFor(site.plan).id) || !(await seated(site))) return 0;
  const m = month();
  if (await ran(siteId, "reviews", m)) return 0;
  const settings = await settingsFor(siteId);
  if (!settings) return 0;
  const { cpcLocation } = await import("./gap-cpc.server");
  const location = (await cpcLocation(siteId).catch(() => null)) ?? 2840;
  const { monthlyBudget } = await import("./matrix.server");
  const plan = planFor(site.plan).id;
  const allowed = new Set([YOU, ...(await competitorsOf(siteId))]);
  let posted = 0;
  for (const [subject, profile] of Object.entries(settings.profiles)) {
    if (!allowed.has(subject)) continue;
    for (const source of REVIEW_SOURCES) {
      const value = profile[source];
      if (!value) continue;
      await dfs.checkBudget(site.user_id, monthlyBudget(plan), REVIEW_COST, "reviews");
      const { cost, tasks } = await dfs.dfs(
        `${REVIEW_PATH[source]}/task_post`,
        [reviewBody(source, value, location)],
        f,
      );
      await dfs.recordSpend(site.user_id, cost, "reviews");
      const t = tasks[0];
      if (t?.status_code === 20100) {
        await exec(
          "INSERT IGNORE INTO listening_tasks (task_id, site_id, source, subject, posted_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())",
          [t.id, siteId, source, subject],
        );
        posted += 1;
      }
    }
  }
  await markRan(siteId, "reviews", m);
  return posted;
}

/** Hourly: collects finished review tasks. Returns how many were stored. */
export async function collectReviews(f: typeof fetch = fetch): Promise<number> {
  if (!dfs.dfsConfigured()) return 0;
  const mine = await rows<{
    task_id: string;
    site_id: number;
    source: ReviewSource;
    subject: string;
  }>("SELECT task_id, site_id, source, subject FROM listening_tasks");
  if (!mine.length) return 0;
  const byId = new Map(mine.map((t) => [t.task_id, t]));
  let stored = 0;
  for (const source of [...new Set(mine.map((t) => t.source))]) {
    let ready: Array<{ id: string }> = [];
    try {
      ready = ((await dfs.dfs(`${REVIEW_PATH[source]}/tasks_ready`, undefined, f)).tasks[0]
        ?.result ?? []) as Array<{ id: string }>;
    } catch (error) {
      console.warn(`Review ${source} tasks_ready failed:`, (error as Error).message);
      continue;
    }
    for (const r of ready) {
      const task = byId.get(r.id);
      if (!task) continue;
      try {
        const got = await dfs.dfs(
          `${REVIEW_PATH[source]}/task_get${ADVANCED[source] ? "/advanced" : ""}/${r.id}`,
          undefined,
          f,
        );
        const t = got.tasks[0];
        if (t && t.status_code === 20000) {
          await storeReviews(task.site_id, task.subject, source, t.result?.[0] ?? null);
          stored += 1;
        }
      } catch (error) {
        console.warn(`Review task ${r.id} not collected:`, (error as Error).message);
        continue;
      }
      await exec("DELETE FROM listening_tasks WHERE task_id = ?", [r.id]);
    }
  }
  await exec("DELETE FROM listening_tasks WHERE posted_at < UTC_TIMESTAMP() - INTERVAL 4 DAY");
  await exec(
    "DELETE FROM listening_reviews WHERE fetched_at < UTC_TIMESTAMP() - INTERVAL 13 MONTH",
  );
  await exec("DELETE FROM listening_mentions WHERE found_on < UTC_DATE() - INTERVAL 13 MONTH");
  return stored;
}

async function storeReviews(
  siteId: number,
  subject: string,
  source: ReviewSource,
  result: unknown,
): Promise<void> {
  const { summary, reviews } = parseReviews(result);
  await exec(
    `INSERT INTO listening_review_totals (site_id, subject, source, title, rating, reviews, fetched_at)
      VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
      ON DUPLICATE KEY UPDATE title = VALUES(title), rating = VALUES(rating), reviews = VALUES(reviews),
        fetched_at = VALUES(fetched_at)`,
    [siteId, subject.slice(0, 150), source, summary.title, summary.rating, summary.count],
  );
  for (const r of reviews)
    await exec(
      `INSERT INTO listening_reviews (site_id, subject, source, review_id, rating, text, answered, published, author, fetched_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
        ON DUPLICATE KEY UPDATE answered = VALUES(answered), fetched_at = VALUES(fetched_at)`,
      [
        siteId,
        subject,
        source,
        r.id,
        r.rating,
        r.text,
        r.answered ? 1 : 0,
        /^\d{4}-\d{2}-\d{2}$/.test(r.published ?? "") ? r.published : null,
        r.author,
      ],
    );
}

// ---------- running ----------

/** Runs everything due for one site. Failures are logged and retried next time. */
export async function runDue(siteId: number, f: typeof fetch = fetch): Promise<void> {
  if (!dfs.dfsConfigured()) return;
  for (const [name, job] of [
    ["mentions", runMentions],
    ["questions", runQuestions],
    ["tone", runTone],
    ["reviews", postReviews],
  ] as const) {
    try {
      await job(siteId, f);
    } catch (error) {
      console.warn(`Social listening ${name} for site ${siteId} failed:`, (error as Error).message);
      // A spending cap reached stops the rest for now.
      if (error instanceof dfs.DfsError) break;
      // Anything else waits a day rather than retrying every hour.
      await exec(
        "INSERT IGNORE INTO listening_runs (site_id, kind, period, ran_at) VALUES (?, 'failed', ?, UTC_TIMESTAMP())",
        [siteId, isoDay()],
      ).catch(() => undefined);
    }
  }
}

const starting = new Set<number>();
function startFirst(siteId: number): void {
  if (starting.has(siteId)) return;
  starting.add(siteId);
  void runDue(siteId)
    .catch((e) => console.warn("Social listening first run failed:", e))
    .finally(() => starting.delete(siteId));
}

/** Hourly: collect reviews, then run what is due for up to `batch` set-up sites. */
export async function runAllDue(batch = 10, f: typeof fetch = fetch): Promise<void> {
  if (!dfs.dfsConfigured()) return;
  await collectReviews(f);
  const week = weekOf();
  const m = month();
  const due = await rows<{ site_id: number }>(
    `SELECT l.site_id FROM listening_settings l JOIN sites s ON s.id = l.site_id JOIN users u ON u.id = s.user_id
      WHERE u.plan IN ('pro', 'agency', 'enterprise') AND l.enabled = 1
        AND (NOT EXISTS (SELECT 1 FROM listening_runs r WHERE r.site_id = l.site_id AND r.kind = 'mentions' AND r.period = ?)
          OR NOT EXISTS (SELECT 1 FROM listening_runs r WHERE r.site_id = l.site_id AND r.kind = 'tone' AND r.period = ?)
          OR NOT EXISTS (SELECT 1 FROM listening_runs r WHERE r.site_id = l.site_id AND r.kind = 'reviews' AND r.period = ?)
          OR (l.topics <> '[]' AND NOT EXISTS (SELECT 1 FROM listening_runs r WHERE r.site_id = l.site_id AND r.kind = 'questions' AND r.period = ?)))
        AND NOT EXISTS (SELECT 1 FROM listening_runs r WHERE r.site_id = l.site_id AND r.kind = 'failed' AND r.period = ?)
      LIMIT ${Math.max(1, Math.floor(batch))}`,
    [week, m, m, week, isoDay()],
  );
  for (const d of due) await runDue(Number(d.site_id), f);
}

// ---------- settings ----------

export async function saveSettings(user: User, input: unknown): Promise<void> {
  if (!listeningAvailable(planFor(user.plan).id))
    throw new ListeningError("Social listening is on Pro and above.");
  const siteId = await activeSiteId(user.id);
  if (!siteId) throw new ListeningError("Add a site first.");
  const current = await first<{ enabled: number }>(
    "SELECT enabled FROM listening_settings WHERE site_id = ?",
    [siteId],
  );
  if (current && !current.enabled)
    throw new ListeningError("Social listening is off for this site. Switch it on first.");
  const d = (input ?? {}) as { topics?: unknown; profiles?: unknown };
  const topics = (Array.isArray(d.topics) ? d.topics : [])
    .map((t) => (typeof t === "string" ? t.trim().replace(/\s+/g, " ").slice(0, 80) : ""))
    .filter((t) => t.length >= 3);
  const unique = [...new Map(topics.map((t) => [t.toLowerCase(), t])).values()];
  if (unique.length > MAX_TOPICS) throw new ListeningError(`Choose up to ${MAX_TOPICS} topics.`);
  const allowed = new Set([YOU, ...(await competitorsOf(siteId))]);
  const profiles: Profiles = {};
  const bad: string[] = [];
  for (const [subject, raw] of Object.entries((d.profiles ?? {}) as Record<string, unknown>)) {
    if (!allowed.has(subject) || !raw || typeof raw !== "object") continue;
    for (const source of REVIEW_SOURCES) {
      const v = (raw as Record<string, unknown>)[source];
      if (typeof v !== "string" || !v.trim()) continue;
      const clean = cleanProfile(source, v);
      if (!clean) {
        bad.push(`${SOURCE_NAME[source]} for ${subject === YOU ? "you" : subject}`);
        continue;
      }
      (profiles[subject] ??= {})[source] = clean;
    }
  }
  if (bad.length)
    throw new ListeningError(`Check these, they do not look right: ${bad.join(", ")}.`);
  const before = await settingsFor(siteId);
  await exec(
    `INSERT INTO listening_settings (site_id, topics, profiles, updated_at) VALUES (?, ?, ?, UTC_TIMESTAMP())
      ON DUPLICATE KEY UPDATE topics = VALUES(topics), profiles = VALUES(profiles), updated_at = VALUES(updated_at)`,
    [siteId, JSON.stringify(unique), JSON.stringify(profiles)],
  );
  // New topics or review profiles are checked now rather than next week or month.
  if (before && JSON.stringify(before.topics) !== JSON.stringify(unique))
    await exec(
      "DELETE FROM listening_runs WHERE site_id = ? AND kind = 'questions' AND period = ?",
      [siteId, weekOf()],
    );
  if (before && JSON.stringify(before.profiles) !== JSON.stringify(profiles))
    await exec("DELETE FROM listening_runs WHERE site_id = ? AND kind = 'reviews' AND period = ?", [
      siteId,
      month(),
    ]);
  startFirst(siteId);
}

/** A low review turned into a Gap in the Listening Log. */
export async function logReview(user: User, reviewId: number): Promise<number> {
  if (!listeningAvailable(planFor(user.plan).id))
    throw new ListeningError("Social listening is on Pro and above.");
  const siteId = await activeSiteId(user.id);
  const r = siteId
    ? await first<{
        id: number;
        subject: string;
        source: ReviewSource;
        text: string;
        rating: number | null;
        log_id: number | null;
      }>(
        "SELECT id, subject, source, text, rating, log_id FROM listening_reviews WHERE id = ? AND site_id = ?",
        [reviewId, siteId],
      )
    : null;
  if (!r) throw new ListeningError("That review was not found.");
  if (r.log_id) return Number(r.log_id);
  const { addLog } = await import("./gaps.server");
  const first1 = r.text.split(/(?<=[.!?])\s/)[0] ?? r.text;
  const entry = await addLog(user, {
    type: "Gap",
    platform: `${SOURCE_NAME[r.source]} reviews`,
    source: "",
    topic: first1.slice(0, 200),
    angle:
      `A ${r.subject === YOU ? "customer of yours" : `${r.subject} customer`} gave ${r.rating ?? "a low"} star${r.rating === 1 ? "" : "s"}: ${r.text}`.slice(
        0,
        500,
      ),
  });
  await exec("UPDATE listening_reviews SET log_id = ? WHERE id = ?", [entry.id, r.id]);
  return entry.id;
}

// ---------- reading ----------

export type MentionRow = Mention & {
  id: number;
  subject: string;
  kind: MentionKind;
  foundOn: string;
  logged: boolean;
};

export type ReviewRow = {
  id: number;
  subject: string;
  source: ReviewSource;
  rating: number | null;
  text: string;
  answered: boolean;
  published: string | null;
  logged: boolean;
};

export type ListeningState = {
  available: boolean;
  siteUrl: string | null;
  brand: string;
  competitors: string[];
  settings: Settings;
  topicSuggestions: string[];
  /** True while the first run is going. */
  working: boolean;
  lastRun: {
    mentions: string | null;
    questions: string | null;
    tone: string | null;
    reviews: string | null;
  };
  mentions: MentionRow[];
  questions: MentionRow[];
  tone: Array<{ subject: string; month: string; split: ToneSplit }>;
  totals: Array<{
    subject: string;
    source: ReviewSource;
    title: string;
    rating: number | null;
    reviews: number | null;
    fetchedAt: string;
  }>;
  unanswered: ReviewRow[];
  painPoints: ReviewRow[];
  reviewsWaiting: number;
  /** Sites with social listening on, against the plan's allowance, and whether this one is on. */
  seats: { limit: number; used: number; on: boolean };
};

export async function listeningState(user: User, forSite?: number): Promise<ListeningState> {
  const plan = planFor(user.plan).id;
  const empty: ListeningState = {
    available: listeningAvailable(plan),
    siteUrl: null,
    brand: "",
    competitors: [],
    settings: { topics: [], profiles: {} },
    topicSuggestions: [],
    working: false,
    lastRun: { mentions: null, questions: null, tone: null, reviews: null },
    mentions: [],
    questions: [],
    tone: [],
    totals: [],
    unanswered: [],
    painPoints: [],
    reviewsWaiting: 0,
    seats: { limit: listeningSites(plan), used: 0, on: false },
  };
  if (!empty.available) return empty;
  const siteId = forSite ?? (await activeSiteId(user.id));
  if (!siteId) return empty;
  const site = await siteRow(siteId);
  if (!site) return empty;
  let settings = await settingsFor(siteId);
  const on = await enabledSites(user.id);
  const seats = { limit: listeningSites(plan), used: on.length, on: false };
  const row = await first<{ enabled: number }>(
    "SELECT enabled FROM listening_settings WHERE site_id = ?",
    [siteId],
  );
  // Off for this site, or no seat left for a site never set up: show the switch, run nothing.
  if ((row && !row.enabled) || (!row && on.length >= seats.limit))
    return { ...empty, siteUrl: site.url, brand: await nameFor(site, YOU), seats };
  if (row && !on.slice(0, seats.limit).includes(siteId))
    return { ...empty, siteUrl: site.url, brand: await nameFor(site, YOU), seats };
  seats.on = true;
  if (!row) seats.used += 1;
  // The first visit sets the site up and starts Monday's check straight away.
  if (!settings) {
    await exec(
      "INSERT IGNORE INTO listening_settings (site_id, topics, profiles, updated_at) VALUES (?, '[]', '{}', UTC_TIMESTAMP())",
      [siteId],
    );
    settings = { topics: [], profiles: {} };
    if (dfs.dfsConfigured()) startFirst(siteId);
  }
  const toRow = (r: {
    id: number;
    kind: MentionKind;
    subject: string;
    url: string;
    domain: string;
    title: string;
    snippet: string;
    page_type: string;
    tone: string | null;
    emotions: string;
    published: Date | string | null;
    found_on: Date | string;
    log_id: number | null;
  }): MentionRow => ({
    id: Number(r.id),
    kind: r.kind,
    subject: r.subject,
    url: r.url,
    domain: r.domain,
    title: r.title,
    snippet: r.snippet,
    pageType: r.page_type,
    tone: (r.tone as Mention["tone"]) ?? null,
    emotions: r.emotions ? r.emotions.split(",") : [],
    published: r.published ? new Date(r.published).toISOString().slice(0, 10) : null,
    foundOn: new Date(r.found_on).toISOString().slice(0, 10),
    logged: Boolean(r.log_id),
  });
  const recent = (
    await rows<Parameters<typeof toRow>[0]>(
      `SELECT * FROM listening_mentions WHERE site_id = ? AND found_on >= ? ORDER BY found_on DESC, id DESC LIMIT 400`,
      [siteId, isoDay(30)],
    )
  ).map(toRow);
  const toneOrder = (t: Mention["tone"]) => (t === "negative" ? 0 : t === "neutral" ? 1 : 2);
  const runs = await rows<{ kind: string; ran_at: Date | string }>(
    "SELECT kind, MAX(ran_at) AS ran_at FROM listening_runs WHERE site_id = ? GROUP BY kind",
    [siteId],
  );
  const runAt = (k: string) => {
    const r = runs.find((x) => x.kind === k);
    return r ? new Date(r.ran_at).toISOString() : null;
  };
  const tone = (
    await rows<{ subject: string; month: string; data: string }>(
      `SELECT subject, month, data FROM listening_tone WHERE site_id = ?
        AND month = (SELECT MAX(month) FROM listening_tone WHERE site_id = ?)`,
      [siteId, siteId],
    )
  ).flatMap((t) => {
    try {
      return [{ subject: t.subject, month: t.month, split: JSON.parse(t.data) as ToneSplit }];
    } catch {
      return [];
    }
  });
  const totals = (
    await rows<{
      subject: string;
      source: ReviewSource;
      title: string;
      rating: number | null;
      reviews: number | null;
      fetched_at: Date | string;
    }>(
      "SELECT subject, source, title, rating, reviews, fetched_at FROM listening_review_totals WHERE site_id = ?",
      [siteId],
    )
  ).map((t) => ({
    subject: t.subject,
    source: t.source,
    title: t.title,
    rating: t.rating === null ? null : Number(t.rating),
    reviews: t.reviews === null ? null : Number(t.reviews),
    fetchedAt: new Date(t.fetched_at).toISOString(),
  }));
  const reviewRows = (
    await rows<{
      id: number;
      subject: string;
      source: ReviewSource;
      rating: number | null;
      text: string;
      answered: number;
      published: Date | string | null;
      log_id: number | null;
    }>(
      `SELECT id, subject, source, rating, text, answered, published, log_id FROM listening_reviews
        WHERE site_id = ? AND rating IS NOT NULL AND rating <= 2 ORDER BY published DESC, id DESC LIMIT 300`,
      [siteId],
    )
  ).map((r): ReviewRow => ({
    id: Number(r.id),
    subject: r.subject,
    source: r.source,
    rating: r.rating === null ? null : Number(r.rating),
    text: r.text,
    answered: Boolean(r.answered),
    published: r.published ? new Date(r.published).toISOString().slice(0, 10) : null,
    logged: Boolean(r.log_id),
  }));
  const clusters = (
    await rows<{ name: string }>(
      "SELECT name FROM clusters WHERE site_id = ? ORDER BY id LIMIT 10",
      [siteId],
    )
  ).map((c) => c.name);
  const waiting = await first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM listening_tasks WHERE site_id = ?",
    [siteId],
  );
  return {
    ...empty,
    siteUrl: site.url,
    brand: await nameFor(site, YOU),
    competitors: await competitorsOf(siteId),
    settings,
    topicSuggestions: clusters.filter(
      (c) => !settings!.topics.some((t) => t.toLowerCase() === c.toLowerCase()),
    ),
    working: starting.has(siteId),
    lastRun: {
      mentions: runAt("mentions"),
      questions: runAt("questions"),
      tone: runAt("tone"),
      reviews: runAt("reviews"),
    },
    mentions: recent
      .filter((m) => m.kind !== "question")
      .sort(
        (a, b) =>
          Number(a.kind !== "brand") - Number(b.kind !== "brand") ||
          toneOrder(a.tone) - toneOrder(b.tone),
      ),
    questions: recent.filter((m) => m.kind === "question"),
    tone,
    totals,
    unanswered: reviewRows.filter((r) => r.subject === YOU && !r.answered).slice(0, 30),
    painPoints: reviewRows
      .filter((r) => r.subject !== YOU && isLow({ ...r, id: String(r.id), author: "" }))
      .slice(0, 60),
    reviewsWaiting: Number(waiting?.n ?? 0),
    seats,
  };
}
