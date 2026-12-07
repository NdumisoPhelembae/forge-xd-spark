// DataForSEO client for SEO Intelligence. Standard queue only (task_post,
// tasks_ready, task_get), never live mode for SERPs. Every result is stored so
// a keyword and country is paid for once and shared for 7 days, and the stored
// SERPs build up history. Spending is capped per account each month and for
// the whole service each day. Server only.
import { db, exec, first, rows } from "./db.server";
import { parseFeatures, type SerpFeatures } from "../serp-features";
import type { Device, SerpItem } from "../matrix";

const API = "https://api.dataforseo.com/v3";
export const SERP_FRESH_DAYS = 7;
export const VOLUME_FRESH_DAYS = 30;
/** Visibility Gap prices change slowly, so they are rechecked every 3 months (Ndumiso, 30 November 2026). */
export const CPC_FRESH_DAYS = 90;
/** Organic positions tracked. */
export const SERP_DEPTH = 20;
/**
 * Results asked for. Videos, People Also Ask and other features count towards
 * the depth, so 20 results often hold only about 12 organic ones; 40 reaches 20.
 */
export const SERP_REQUEST_DEPTH = 40;

/** Estimated cost of one SERP task (four pages of 10 at $0.0006). */
/** Four pages of 10 results at $0.0006, plus $0.0006 to load AI Overviews Google builds after the page. */
export const SERP_TASK_COST = 0.003;
export const VOLUME_TASK_COST = 0.06;
export const LABS_TASK_COST = 0.02;

export class DfsError extends Error {}

/**
 * What a customer sees when the data provider refuses a request. The provider's
 * own name and raw message never reach the page; they go to the server log, the
 * owner's email and the admin System card instead.
 */
export function publicDfsMessage(httpStatus: number, code?: number): string {
  if (httpStatus === 401 || code === 40100)
    return "Competitor data is not connected properly yet. We have been notified.";
  if (httpStatus === 402 || (code !== undefined && code >= 40200 && code < 40300))
    return "Competitor data is unavailable right now. We have been notified and are fixing it.";
  return "Competitor data is unavailable right now. Please try again later.";
}

/**
 * What a paid call was for, so spend can be read by feature
 * (Ndumiso, 7 December 2026).
 */
export type DfsFeature =
  | "serp"
  | "volume"
  | "competitors"
  | "ranked"
  | "intents"
  | "backlinks"
  | "content"
  | "reviews"
  | "ai_answers"
  | "ai_known"
  | "ai_mentions";

/** Provider failures in a row before every paid call pauses. */
export const OUTAGE_FAILURES = 5;
/** How long paid calls pause after that. */
export const OUTAGE_MINUTES = 60;
/** A budget hold older than this no longer counts (a crash cannot block spending for long). */
export const HOLD_MINUTES = 15;

export function dfsConfigured(): boolean {
  return Boolean(
    process.env["DATAFORSEO_LOGIN"]?.trim() && process.env["DATAFORSEO_PASSWORD"]?.trim(),
  );
}

/** Service wide daily cap in US dollars, on top of the limit set in the DataForSEO dashboard. */
export function dailyLimit(): number {
  const v = Number(process.env["DATAFORSEO_DAILY_LIMIT_USD"]);
  return Number.isFinite(v) && v > 0 ? v : 3;
}

type DfsTask = {
  id: string;
  status_code: number;
  status_message: string;
  cost?: number;
  data?: { tag?: string };
  result?: unknown[] | null;
};

export async function dfs(
  path: string,
  body?: unknown,
  f: typeof fetch = fetch,
): Promise<{ cost: number; tasks: DfsTask[] }> {
  if (!dfsConfigured()) throw new DfsError("Competitor data is not set up yet.");
  // A paid call waits while the provider is paused after an outage; reading
  // results that are already paid for still goes ahead.
  if (body && (await pausedUntil()))
    throw new DfsError("Competitor data is unavailable right now. Please try again in an hour.");
  const auth = Buffer.from(
    `${process.env["DATAFORSEO_LOGIN"]!.trim()}:${process.env["DATAFORSEO_PASSWORD"]!.trim()}`,
  ).toString("base64");
  let res: Response;
  try {
    res = await f(`${API}${path}`, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Basic ${auth}`, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (error) {
    const detail = `no answer: ${error instanceof Error ? error.message : String(error)}`;
    console.error("Competitor data request failed:", path, detail);
    await providerFailed(detail);
    throw new DfsError("Competitor data did not answer. Please try again in a few minutes.");
  }
  const data = (await res.json().catch(() => null)) as {
    status_code?: number;
    status_message?: string;
    cost?: number;
    tasks?: DfsTask[];
  } | null;
  if (!res.ok || !data || data.status_code !== 20000) {
    // The detail keeps the HTTP status and code: the message alone can read "Ok."
    // on a refused request (7 December 2026).
    const detail = `HTTP ${res.status}, code ${data?.status_code ?? "none"}: ${data?.status_message ?? "no message"}`;
    console.error("Competitor data request failed:", path, detail);
    if (providerProblem(res.status, data?.status_code)) await providerFailed(detail);
    throw new DfsError(publicDfsMessage(res.status, data?.status_code));
  }
  if (body) await providerOk();
  return { cost: Number(data.cost ?? 0), tasks: data.tasks ?? [] };
}

// ---------- spending ----------

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Records what a paid call cost: per account, for the whole service, and by
 * feature. It also takes the cost off the budget held for that call.
 */
export async function recordSpend(
  userId: number,
  cost: number,
  feature: DfsFeature,
): Promise<void> {
  if (!(cost > 0)) return;
  for (const id of [userId, 0]) {
    await exec(
      `INSERT INTO dfs_spend (day, user_id, cost) VALUES (?, ?, ?)
        ON DUPLICATE KEY UPDATE cost = cost + VALUES(cost)`,
      [today(), id, cost],
    );
  }
  await exec(
    `INSERT INTO dfs_spend_feature (day, user_id, feature, cost) VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE cost = cost + VALUES(cost)`,
    [today(), userId, feature, cost],
  );
  await exec(
    `UPDATE dfs_holds SET amount = GREATEST(amount - ?, 0)
      WHERE user_id = ? AND feature = ? ORDER BY id DESC LIMIT 1`,
    [cost, userId, feature],
  );
}

export async function spentToday(): Promise<number> {
  const row = await first<{ c: number }>(
    "SELECT cost AS c FROM dfs_spend WHERE day = ? AND user_id = 0",
    [today()],
  );
  return Number(row?.c ?? 0);
}

export async function spentThisMonth(userId: number): Promise<number> {
  const row = await first<{ c: number | null }>(
    "SELECT SUM(cost) AS c FROM dfs_spend WHERE user_id = ? AND day >= DATE_FORMAT(UTC_DATE(), '%Y-%m-01')",
    [userId],
  );
  return Number(row?.c ?? 0);
}

/** Budget held by calls still in flight: the whole service's, and one account's. */
async function held(userId: number): Promise<{ all: number; mine: number }> {
  const r = await first<{ all_: number | null; mine: number | null }>(
    `SELECT SUM(amount) AS all_, SUM(CASE WHEN user_id = ? THEN amount ELSE 0 END) AS mine
       FROM dfs_holds WHERE created_at > UTC_TIMESTAMP() - INTERVAL ${HOLD_MINUTES} MINUTE`,
    [userId],
  );
  return { all: Number(r?.all_ ?? 0), mine: Number(r?.mine ?? 0) };
}

/**
 * Holds `estimate` of the budget before a paid call is posted, or throws when
 * it would pass the account's month or the service's day. The check and the
 * hold happen under one database lock, so two calls at the same moment cannot
 * both pass on the same money. recordSpend then takes the real cost off the
 * hold; what is left over stops counting after 15 minutes.
 */
export async function checkBudget(
  userId: number,
  monthly: number,
  estimate: number,
  feature: DfsFeature,
): Promise<void> {
  const { addonBudget } = await import("./addons.server");
  // Add-on packs raise the cap by 20% of their price.
  const cap = monthly + (await addonBudget(userId).catch(() => 0));
  const conn = await (await db()).getConnection();
  let over: "day" | "month" | null = null;
  try {
    const [lock] = await conn.query("SELECT GET_LOCK('fx_dfs_budget', 10) AS ok");
    if (Number((lock as Array<{ ok: number | null }>)[0]?.ok) !== 1)
      throw new DfsError("Competitor data is busy. Please try again in a moment.");
    try {
      const h = await held(userId);
      if ((await spentToday()) + h.all + estimate > dailyLimit()) over = "day";
      else if ((await spentThisMonth(userId)) + h.mine + estimate > cap) over = "month";
      else
        await exec(
          "INSERT INTO dfs_holds (user_id, feature, amount, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP())",
          [userId, feature, estimate],
        );
    } finally {
      await conn.query("SELECT RELEASE_LOCK('fx_dfs_budget')");
    }
  } finally {
    conn.release();
  }
  if (over === "day") {
    const { alert } = await import("./mail.server");
    await alert(
      "dfs_daily_cap",
      "Competitor data hit the daily spending cap",
      `Today's spend reached the $${dailyLimit()} cap (DATAFORSEO_DAILY_LIMIT_USD). Refreshes continue tomorrow.`,
    );
    throw new DfsError("Competitor data has reached today's limit. Refreshes continue tomorrow.");
  }
  if (over === "month")
    throw new DfsError(
      "This account has used its competitor data budget for the month. Refreshes continue on the 1st.",
    );
  // Old holds are cleared now and then.
  if (Math.random() < 0.05)
    await exec("DELETE FROM dfs_holds WHERE created_at < UTC_TIMESTAMP() - INTERVAL 1 DAY").catch(
      () => undefined,
    );
}

/** Spend by feature for a month (YYYY-MM), across every account. For the owner. */
export async function spendByFeature(
  month: string,
): Promise<Array<{ feature: string; cost: number; accounts: number }>> {
  const list = await rows<{ feature: string; cost: number; accounts: number }>(
    `SELECT feature, SUM(cost) AS cost, COUNT(DISTINCT user_id) AS accounts
       FROM dfs_spend_feature WHERE DATE_FORMAT(day, '%Y-%m') = ?
      GROUP BY feature ORDER BY cost DESC`,
    [month],
  );
  return list.map((r) => ({
    feature: r.feature,
    cost: Number(r.cost),
    accounts: Number(r.accounts),
  }));
}

// ---------- outage switch ----------

/** A failure that says the provider, not the request, has a problem. */
export function providerProblem(httpStatus: number, code?: number): boolean {
  if (httpStatus >= 500 || httpStatus === 402 || httpStatus === 429) return true;
  if (!code) return httpStatus >= 400 && httpStatus !== 404;
  // 50000s: DataForSEO's own errors. 40200s: payment and spending limits on the account.
  return code >= 50000 || (code >= 40200 && code < 40300);
}

async function pausedUntil(): Promise<string | null> {
  const r = await first<{ until: Date | string | null }>(
    "SELECT paused_until AS until FROM dfs_health WHERE id = 1 AND paused_until > UTC_TIMESTAMP()",
  ).catch(() => null);
  return r?.until ? new Date(r.until).toISOString() : null;
}

async function providerFailed(message: string): Promise<void> {
  await exec(
    `INSERT INTO dfs_health (id, failures, last_error) VALUES (1, 1, ?)
      ON DUPLICATE KEY UPDATE failures = failures + 1, last_error = VALUES(last_error)`,
    [message.slice(0, 300)],
  ).catch(() => undefined);
  const r = await first<{ failures: number }>("SELECT failures FROM dfs_health WHERE id = 1").catch(
    () => null,
  );
  if (Number(r?.failures ?? 0) < OUTAGE_FAILURES) return;
  await exec(
    `UPDATE dfs_health SET failures = 0, paused_until = UTC_TIMESTAMP() + INTERVAL ${OUTAGE_MINUTES} MINUTE WHERE id = 1`,
  ).catch(() => undefined);
  const { alert } = await import("./mail.server");
  await alert(
    "dfs_outage",
    "Competitor data paused for an hour",
    `DataForSEO failed ${OUTAGE_FAILURES} times in a row (last: ${message}). Paid data calls pause for ${OUTAGE_MINUTES} minutes, then try again on their own. Saved data keeps showing meanwhile.`,
  ).catch(() => undefined);
}

async function providerOk(): Promise<void> {
  await exec("UPDATE dfs_health SET failures = 0 WHERE id = 1 AND failures > 0").catch(
    () => undefined,
  );
}

// ---------- SERPs ----------

export function serpTag(keyword: string, location: number, device: Device): string {
  return `${location}|${device}|${keyword}`;
}

export async function freshSerp(
  keyword: string,
  location: number,
  device: Device,
  days = SERP_FRESH_DAYS,
): Promise<{
  items: SerpItem[];
  fetchedAt: string;
  info: SerpInfo | null;
  features: SerpFeatures | null;
} | null> {
  const row = await first<{
    items: string;
    info: string | null;
    features: string | null;
    fetched_at: Date | string;
  }>(
    `SELECT items, info, features, fetched_at FROM dfs_serp WHERE keyword = ? AND location = ? AND device = ?
       AND fetched_at > UTC_TIMESTAMP() - INTERVAL ? DAY AND info LIKE '%"depth":%' 
     ORDER BY id DESC LIMIT 1`,
    [keyword, location, device, days],
  );
  if (!row) return null;
  let info: SerpInfo | null = null;
  try {
    info = row.info ? (JSON.parse(row.info) as SerpInfo) : null;
  } catch {
    info = null;
  }
  let features: SerpFeatures | null = null;
  try {
    features = row.features ? (JSON.parse(row.features) as SerpFeatures) : null;
  } catch {
    features = null;
  }
  return {
    items: JSON.parse(row.items) as SerpItem[],
    fetchedAt: new Date(row.fetched_at).toISOString(),
    info,
    features,
  };
}

export type SerpInfo = {
  organic: number;
  itemsCount: number | null;
  types: string[];
  seResults: number | null;
  firstTypes: string[];
};

async function pendingTags(kind: string): Promise<Set<string>> {
  const list = await rows<{ tag: string }>(
    "SELECT tag FROM dfs_tasks WHERE kind = ? AND posted_at > UTC_TIMESTAMP() - INTERVAL 1 DAY",
    [kind],
  );
  return new Set(list.map((r) => r.tag));
}

/**
 * Queues SERP tasks for keywords with no fresh stored result and none already
 * waiting. Returns how many were queued.
 */
export async function requestSerps(
  userId: number,
  monthlyBudget: number,
  keywords: string[],
  location: number,
  device: Device,
  f: typeof fetch = fetch,
  force = false,
): Promise<number> {
  const waiting = await pendingTags("serp");
  const need: string[] = [];
  for (const k of [...new Set(keywords)]) {
    const tag = serpTag(k, location, device);
    if (waiting.has(tag)) continue;
    if (!force) {
      const fresh = await freshSerp(k, location, device);
      // An empty result is asked for again the next day, in case it was a glitch.
      if (fresh && (fresh.items.length || Date.now() - Date.parse(fresh.fetchedAt) < 86_400_000))
        continue;
    }
    need.push(k);
  }
  if (!need.length) return 0;
  await checkBudget(userId, monthlyBudget, need.length * SERP_TASK_COST, "serp");
  let queued = 0;
  for (let i = 0; i < need.length; i += 100) {
    const batch = need.slice(i, i + 100);
    const { cost, tasks } = await dfs(
      "/serp/google/organic/task_post",
      batch.map((keyword) => ({
        keyword,
        location_code: location,
        language_code: "en",
        device,
        depth: SERP_REQUEST_DEPTH,
        load_async_ai_overview: true,
        tag: serpTag(keyword, location, device),
      })),
      f,
    );
    await recordSpend(userId, cost, "serp");
    const refused = tasks.filter((t) => t.status_code !== 20100);
    // Every search refused: say so, rather than leave a brief "on its way" forever.
    if (tasks.length && refused.length === tasks.length) {
      const t = refused[0]!;
      const detail = `task code ${t.status_code}: ${t.status_message}`;
      console.error("Competitor data search refused:", detail);
      if (providerProblem(200, t.status_code)) await providerFailed(detail);
      throw new DfsError(publicDfsMessage(200, t.status_code));
    }
    for (const t of tasks) {
      if (t.status_code !== 20100 || !t.data?.tag) continue;
      await exec(
        "INSERT IGNORE INTO dfs_tasks (task_id, kind, tag, user_id, posted_at) VALUES (?, 'serp', ?, ?, UTC_TIMESTAMP())",
        [t.id, t.data.tag, userId],
      );
      queued += 1;
    }
  }
  return queued;
}

type OrganicItem = {
  type?: string;
  rank_group?: number;
  domain?: string;
  url?: string;
  title?: string;
};

export function serpItems(result: unknown): SerpItem[] {
  const items = ((result as { items?: OrganicItem[] } | null)?.items ?? []) as OrganicItem[];
  return items
    .filter((i) => i.type === "organic" && typeof i.rank_group === "number" && i.domain)
    .map((i) => ({
      rank: i.rank_group!,
      domain: String(i.domain).slice(0, 200),
      url: String(i.url ?? "").slice(0, 600),
      title: String(i.title ?? "").slice(0, 200),
    }))
    .filter((i) => i.rank <= SERP_DEPTH);
}

/** Collects finished tasks. Returns the SERP tags and volume locations that were stored. */
export async function collectReady(
  f: typeof fetch = fetch,
): Promise<{ serps: string[]; volumes: number[] }> {
  const out = { serps: [] as string[], volumes: [] as number[] };
  const mine = await rows<{ task_id: string; kind: string; tag: string }>(
    "SELECT task_id, kind, tag FROM dfs_tasks",
  );
  if (!mine.length) return out;
  const byId = new Map(mine.map((t) => [t.task_id, t]));
  const kinds = new Set(mine.map((t) => t.kind));

  if (kinds.has("serp")) {
    const ready = await dfs("/serp/google/organic/tasks_ready", undefined, f);
    for (const r of (ready.tasks[0]?.result ?? []) as Array<{ id: string }>) {
      const task = byId.get(r.id);
      if (!task) continue;
      // The advanced format carries the AI Overview with the sites it cites.
      const got = await dfs(`/serp/google/organic/task_get/advanced/${r.id}`, undefined, f);
      const t = got.tasks[0];
      if (t && t.status_code === 20000) {
        const [loc, device, ...rest] = task.tag.split("|");
        const result = (t.result?.[0] ?? {}) as {
          item_types?: string[];
          items_count?: number;
          se_results_count?: number;
          items?: Array<{ type?: string }> | null;
        };
        const items = serpItems(result);
        // "depth" marks results from the 40 result request; older shallow ones are not reused.
        const info = {
          depth: SERP_REQUEST_DEPTH,
          organic: items.length,
          itemsCount: result.items_count ?? null,
          types: (result.item_types ?? []).slice(0, 12),
          seResults: result.se_results_count ?? null,
          firstTypes: (result.items ?? []).slice(0, 5).map((i) => i?.type ?? "?"),
        };
        if (!items.length)
          console.warn(
            `DataForSEO returned no organic results for "${task.tag}":`,
            JSON.stringify(info),
          );
        await exec(
          "INSERT INTO dfs_serp (keyword, location, device, items, info, features, fetched_at) VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())",
          [
            rest.join("|"),
            Number(loc),
            device,
            JSON.stringify(items),
            JSON.stringify(info).slice(0, 600),
            JSON.stringify(parseFeatures(result)),
          ],
        );
        out.serps.push(task.tag);
      } else if (t) {
        console.warn(
          `DataForSEO task ${r.id} for "${task.tag}" returned ${t.status_code}: ${t.status_message}`,
        );
      }
      await exec("DELETE FROM dfs_tasks WHERE task_id = ?", [r.id]);
    }
  }

  if (kinds.has("volume")) {
    const ready = await dfs("/keywords_data/google_ads/search_volume/tasks_ready", undefined, f);
    for (const r of (ready.tasks[0]?.result ?? []) as Array<{ id: string }>) {
      const task = byId.get(r.id);
      if (!task) continue;
      const got = await dfs(
        `/keywords_data/google_ads/search_volume/task_get/${r.id}`,
        undefined,
        f,
      );
      const t = got.tasks[0];
      const location = Number(task.tag);
      if (t && t.status_code === 20000) {
        for (const v of (t.result ?? []) as Array<{
          keyword?: string;
          search_volume?: number | null;
          cpc?: number | null;
        }>) {
          if (!v.keyword) continue;
          await exec(
            `INSERT INTO dfs_volume (keyword, location, volume, cpc, fetched_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())
              ON DUPLICATE KEY UPDATE volume = VALUES(volume), cpc = VALUES(cpc), fetched_at = VALUES(fetched_at)`,
            [
              v.keyword.toLowerCase().slice(0, 120),
              location,
              v.search_volume ?? null,
              v.cpc ?? null,
            ],
          );
          // Every result is kept, so prices and volumes can be compared over time.
          await exec(
            `INSERT INTO dfs_volume_history (keyword, location, volume, cpc, fetched_on) VALUES (?, ?, ?, ?, UTC_DATE())
              ON DUPLICATE KEY UPDATE volume = VALUES(volume), cpc = VALUES(cpc)`,
            [
              v.keyword.toLowerCase().slice(0, 120),
              location,
              v.search_volume ?? null,
              v.cpc ?? null,
            ],
          );
        }
        out.volumes.push(location);
      }
      await exec("DELETE FROM dfs_tasks WHERE task_id = ?", [r.id]);
    }
  }
  // Tasks drop off DataForSEO's ready list after three days; forget ours too.
  await exec("DELETE FROM dfs_tasks WHERE posted_at < UTC_TIMESTAMP() - INTERVAL 3 DAY");
  return out;
}

// ---------- search volume: one grouped task a day per country ----------

/** Keywords in use (matrix and Visibility Gap prices) with no volume or stale volume, posted as one task per country at most every 3 hours. */
export async function requestVolumes(f: typeof fetch = fetch): Promise<number> {
  const needed = await rows<{ keyword: string; location: number }>(
    // Competitor matrix keywords, plus Visibility Gap keywords queued for a cost per click.
    // Matrix keywords refresh every 30 days, Visibility Gap prices every 90.
    `SELECT DISTINCT q.keyword, q.location FROM (
        SELECT k.keyword, s.location, ? AS days FROM matrix_keywords k
          JOIN matrix_settings s ON s.site_id = k.site_id
        UNION ALL SELECT k.keyword, l.location, ? AS days FROM matrix_keywords k
          JOIN matrix_locations l ON l.site_id = k.site_id
        UNION ALL SELECT keyword, location, ? AS days FROM cpc_keywords
      ) q
       LEFT JOIN dfs_volume v ON v.keyword = q.keyword AND v.location = q.location
      WHERE v.keyword IS NULL OR v.fetched_at < UTC_TIMESTAMP() - INTERVAL q.days DAY`,
    [VOLUME_FRESH_DAYS, VOLUME_FRESH_DAYS, CPC_FRESH_DAYS],
  );
  if (!needed.length) return 0;
  const posted = await rows<{ tag: string }>(
    // At most one task per country every 3 hours, so new keywords wait hours, not a day.
    "SELECT tag FROM dfs_tasks WHERE kind = 'volume' AND posted_at > UTC_TIMESTAMP() - INTERVAL 3 HOUR",
  );
  const postedToday = new Set(posted.map((p) => Number(p.tag)));
  const byLocation = new Map<number, string[]>();
  for (const n of needed) {
    const loc = Number(n.location);
    if (postedToday.has(loc)) continue;
    byLocation.set(loc, [...(byLocation.get(loc) ?? []), n.keyword]);
  }
  let tasks = 0;
  for (const [location, list] of byLocation) {
    for (let i = 0; i < list.length; i += 1000) {
      if ((await spentToday()) + VOLUME_TASK_COST > dailyLimit()) return tasks;
      const { cost, tasks: created } = await dfs(
        "/keywords_data/google_ads/search_volume/task_post",
        [
          {
            keywords: list.slice(i, i + 1000),
            location_code: location,
            language_code: "en",
            tag: String(location),
          },
        ],
        f,
      );
      await exec(
        `INSERT INTO dfs_spend (day, user_id, cost) VALUES (?, 0, ?) ON DUPLICATE KEY UPDATE cost = cost + VALUES(cost)`,
        [today(), cost],
      );
      await exec(
        `INSERT INTO dfs_spend_feature (day, user_id, feature, cost) VALUES (?, 0, 'volume', ?)
          ON DUPLICATE KEY UPDATE cost = cost + VALUES(cost)`,
        [today(), cost],
      );
      for (const t of created) {
        if (t.status_code !== 20100) continue;
        await exec(
          "INSERT IGNORE INTO dfs_tasks (task_id, kind, tag, user_id, posted_at) VALUES (?, 'volume', ?, NULL, UTC_TIMESTAMP())",
          [t.id, String(location)],
        );
        tasks += 1;
      }
    }
  }
  return tasks;
}

// ---------- competitor discovery (Labs, live, once per site a month) ----------

const GENERIC =
  /(^|\.)(wikipedia\.org|youtube\.com|reddit\.com|facebook\.com|quora\.com|linkedin\.com|instagram\.com|x\.com|twitter\.com|tiktok\.com|pinterest\.com|amazon\.[a-z.]+|medium\.com|google\.[a-z.]+)$/;

export async function discoverCompetitors(
  userId: number,
  monthlyBudget: number,
  target: string,
  location: number,
  f: typeof fetch = fetch,
): Promise<Array<{ domain: string; shared: number; avgPosition: number | null }>> {
  await checkBudget(userId, monthlyBudget, LABS_TASK_COST, "competitors");
  const { cost, tasks } = await dfs(
    "/dataforseo_labs/google/competitors_domain/live",
    [{ target, location_code: location, language_code: "en", limit: 20 }],
    f,
  );
  await recordSpend(userId, cost, "competitors");
  const items = ((tasks[0]?.result?.[0] as { items?: Array<Record<string, unknown>> } | undefined)
    ?.items ?? []) as Array<{
    domain?: string;
    avg_position?: number;
    intersections?: number;
  }>;
  return items
    .filter((i) => i.domain && !GENERIC.test(i.domain) && !i.domain.endsWith(target))
    .slice(0, 10)
    .map((i) => ({
      domain: String(i.domain),
      shared: Number(i.intersections ?? 0),
      avgPosition: typeof i.avg_position === "number" ? Math.round(i.avg_position * 10) / 10 : null,
    }));
}

// ---------- keyword ideas: what a domain ranks for (Labs, live) ----------

export type RankedKeyword = {
  keyword: string;
  volume: number | null;
  cpc: number | null;
  intent: string | null;
  rank: number;
  url: string;
};

/** The searches a domain ranks for in the top 20, highest volume first (Labs ranked keywords). */
export async function rankedKeywords(
  userId: number,
  monthlyBudget: number,
  target: string,
  location: number,
  limit: number,
  f: typeof fetch = fetch,
): Promise<RankedKeyword[]> {
  await checkBudget(userId, monthlyBudget, 0.012 + limit * 0.00012, "ranked");
  const { cost, tasks } = await dfs(
    "/dataforseo_labs/google/ranked_keywords/live",
    [
      {
        target,
        location_code: location,
        language_code: "en",
        limit,
        order_by: ["keyword_data.keyword_info.search_volume,desc"],
        filters: [["ranked_serp_element.serp_item.rank_group", "<=", 20]],
      },
    ],
    f,
  );
  await recordSpend(userId, cost, "ranked");
  const items = ((tasks[0]?.result?.[0] as { items?: unknown[] } | undefined)?.items ??
    []) as Array<{
    keyword_data?: {
      keyword?: string;
      keyword_info?: { search_volume?: number | null; cpc?: number | null };
      search_intent_info?: { main_intent?: string | null };
    };
    ranked_serp_element?: { serp_item?: { rank_group?: number; url?: string } };
  }>;
  return items
    .filter(
      (i) =>
        i.keyword_data?.keyword && typeof i.ranked_serp_element?.serp_item?.rank_group === "number",
    )
    .map((i) => ({
      keyword: String(i.keyword_data!.keyword).toLowerCase().slice(0, 120),
      volume: i.keyword_data?.keyword_info?.search_volume ?? null,
      cpc: i.keyword_data?.keyword_info?.cpc ?? null,
      intent: i.keyword_data?.search_intent_info?.main_intent ?? null,
      rank: i.ranked_serp_element!.serp_item!.rank_group!,
      url: String(i.ranked_serp_element?.serp_item?.url ?? "").slice(0, 600),
    }));
}

/**
 * The main intent of each search (informational, navigational, commercial,
 * transactional), from Labs Search Intent. One task for up to 1,000 searches.
 */
export async function searchIntents(
  userId: number,
  monthlyBudget: number,
  keywords: string[],
  f: typeof fetch = fetch,
): Promise<Map<string, string>> {
  const list = [...new Set(keywords.map((k) => k.trim().toLowerCase()).filter(Boolean))].slice(
    0,
    1000,
  );
  const out = new Map<string, string>();
  if (!list.length) return out;
  await checkBudget(userId, monthlyBudget, 0.012 + list.length * 0.00012, "intents");
  const { cost, tasks } = await dfs(
    "/dataforseo_labs/google/search_intent/live",
    [{ keywords: list, language_code: "en" }],
    f,
  );
  await recordSpend(userId, cost, "intents");
  const items = ((tasks[0]?.result?.[0] as { items?: unknown[] } | undefined)?.items ??
    []) as Array<{ keyword?: string; keyword_intent?: { label?: string | null } | null }>;
  for (const i of items) {
    const label = i.keyword_intent?.label;
    if (i.keyword && label) out.set(i.keyword.toLowerCase(), String(label).slice(0, 20));
  }
  return out;
}
