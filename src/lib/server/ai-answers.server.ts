// AI answer tracking (logic: src/lib/ai-answers.ts). Posts each week's
// questions to the paid data standard queue (ChatGPT and Gemini through the
// LLM Scraper, Google AI Mode through the SERP API), and once a month asks
// ChatGPT, Claude and Gemini about the brand with web search off (LLM
// Responses). Results are collected by the hourly job. Never live mode.
// Server only.
import { exec, first, rows } from "./db.server";
import * as dfs from "./dataforseo.server";
import { activeSiteId } from "./sites.server";
import { planFor, type PlanId } from "../plans";
import {
  chooseModel,
  judgeAnswer,
  KNOWN_MODELS,
  knownFor,
  knownQuestions,
  knowsBrand,
  namedCompetitors,
  parseAiMode,
  parseScraper,
  platformsFor,
  QUESTION_LIMIT,
  sameSite,
  siteHost,
  suggestQuestions,
  weekOf,
  type KnownModel,
  type Platform,
  type Source,
} from "../ai-answers";
import { brandFromUrl, parseBrandTerms } from "../visibility-gap";

export class AiAnswersError extends Error {}

type User = { id: number; plan: PlanId };

/** Standard queue prices: $0.0012 a result page, and a $0.01 advance for each model answer. */
const PAGE_COST = 0.0012;
const KNOWN_COST = 0.0102;

const SCRAPER: Record<Exclude<Platform, "ai_mode">, string> = {
  chatgpt: "chat_gpt",
  gemini: "gemini",
};
const PROVIDER: Record<KnownModel, string> = {
  chatgpt: "chat_gpt",
  claude: "claude",
  gemini: "gemini",
};

function postPath(kind: string): string {
  if (kind === "ai_mode") return "/serp/google/ai_mode/task_post";
  if (kind.startsWith("k_"))
    return `/ai_optimization/${PROVIDER[kind.slice(2) as KnownModel]}/llm_responses/task_post`;
  return `/ai_optimization/${SCRAPER[kind as "chatgpt" | "gemini"]}/llm_scraper/task_post`;
}
function readyPath(kind: string): string {
  return postPath(kind).replace(/task_post$/, "tasks_ready");
}
function getPath(kind: string, id: string): string {
  if (kind === "ai_mode") return `/serp/google/ai_mode/task_get/advanced/${id}`;
  if (kind.startsWith("k_"))
    return `/ai_optimization/${PROVIDER[kind.slice(2) as KnownModel]}/llm_responses/task_get/${id}`;
  return `/ai_optimization/${SCRAPER[kind as "chatgpt" | "gemini"]}/llm_scraper/task_get/advanced/${id}`;
}

// ---------- site context ----------

type SiteRow = { id: number; user_id: number; url: string; plan: string };

async function siteRow(siteId: number): Promise<SiteRow | null> {
  return first<SiteRow>(
    "SELECT s.id, s.user_id, s.url, u.plan FROM sites s JOIN users u ON u.id = s.user_id WHERE s.id = ?",
    [siteId],
  );
}

async function brandTerms(userId: number, siteId: number, url: string): Promise<string[]> {
  const { latestGapReport } = await import("./reports.server");
  const report = await latestGapReport(userId, siteId).catch(() => null);
  if (report && report.site.id === siteId && report.settings.brandTerms.length)
    return report.settings.brandTerms;
  return parseBrandTerms(brandFromUrl(url));
}

async function competitorsOf(siteId: number): Promise<string[]> {
  const row = await first<{ competitors: string }>(
    "SELECT competitors FROM matrix_settings WHERE site_id = ?",
    [siteId],
  );
  try {
    return row ? (JSON.parse(row.competitors) as string[]).map(siteHost) : [];
  } catch {
    return [];
  }
}

async function countryOf(siteId: number): Promise<number | null> {
  const { cpcLocation } = await import("./gap-cpc.server");
  return cpcLocation(siteId).catch(() => null);
}

/** The brand name as people write it: the first brand term, or the domain's main word. */
function brandName(terms: string[], url: string): string {
  const t = terms[0] ?? brandFromUrl(url);
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : siteHost(url);
}

// ---------- questions ----------

export type AiQuestion = { id: number; question: string };

export async function questionsFor(siteId: number): Promise<AiQuestion[]> {
  return (
    await rows<{ id: number; question: string }>(
      "SELECT id, question FROM ai_questions WHERE site_id = ? ORDER BY id",
      [siteId],
    )
  ).map((r) => ({ id: Number(r.id), question: r.question }));
}

async function siteForUser(user: User): Promise<{ id: number; url: string }> {
  if (!QUESTION_LIMIT[planFor(user.plan).id])
    throw new AiAnswersError("AI answer tracking is on Starter and above.");
  const id = await activeSiteId(user.id);
  const site = id
    ? await first<{ id: number; url: string }>(
        "SELECT id, url FROM sites WHERE id = ? AND user_id = ?",
        [id, user.id],
      )
    : null;
  if (!site) throw new AiAnswersError("Add a site first.");
  return { id: Number(site.id), url: site.url };
}

export function cleanQuestion(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().replace(/\s+/g, " ").slice(0, 300) : "";
}

export async function addQuestions(user: User, list: unknown): Promise<number> {
  const site = await siteForUser(user);
  const limit = QUESTION_LIMIT[planFor(user.plan).id];
  const wanted = (Array.isArray(list) ? list : [list])
    .map(cleanQuestion)
    .filter((q) => q.length >= 8);
  if (!wanted.length) throw new AiAnswersError("Write a question of at least 8 characters.");
  const have = await questionsFor(site.id);
  const seen = new Set(have.map((q) => q.question.toLowerCase()));
  let added = 0;
  for (const q of wanted) {
    if (seen.has(q.toLowerCase())) continue;
    if (have.length + added >= limit)
      throw new AiAnswersError(
        `Your plan tracks up to ${limit} questions per site. Remove one to add another.`,
      );
    await exec("INSERT IGNORE INTO ai_questions (site_id, question) VALUES (?, ?)", [site.id, q]);
    seen.add(q.toLowerCase());
    added += 1;
  }
  // New questions are asked straight away rather than at the next hourly run.
  if (added) void postAnswers(site.id).catch((e) => console.warn("AI answers not posted:", e));
  return added;
}

export async function removeQuestion(user: User, id: number): Promise<void> {
  const site = await siteForUser(user);
  await exec("DELETE FROM ai_questions WHERE id = ? AND site_id = ?", [id, site.id]);
}

// ---------- posting ----------

async function waiting(siteId: number): Promise<Set<string>> {
  return new Set(
    (
      await rows<{ kind: string; question_id: number | null; period: string; question: string }>(
        "SELECT kind, question_id, period, question FROM ai_tasks WHERE site_id = ?",
        [siteId],
      )
    ).map((t) => `${t.kind}|${t.question_id ?? t.question}|${t.period}`),
  );
}

/**
 * Posts this week's missing answers for a site: every tracked question on
 * every platform its plan includes, skipping those already answered or
 * waiting. Returns how many were posted.
 */
export async function postAnswers(siteId: number, f: typeof fetch = fetch): Promise<number> {
  if (!dfs.dfsConfigured()) return 0;
  const site = await siteRow(siteId);
  if (!site) return 0;
  const plan = planFor(site.plan).id;
  const platforms = platformsFor(plan);
  if (!platforms.length) return 0;
  const location = await countryOf(siteId);
  if (!location) return 0;
  const week = weekOf();
  const questions = (await questionsFor(siteId)).slice(0, QUESTION_LIMIT[plan]);
  if (!questions.length) return 0;
  const done = new Set(
    (
      await rows<{ question_id: number; platform: string }>(
        "SELECT question_id, platform FROM ai_answers WHERE site_id = ? AND week = ?",
        [siteId, week],
      )
    ).map((r) => `${r.platform}|${r.question_id}`),
  );
  const pending = await waiting(siteId);
  const { monthlyBudget } = await import("./matrix.server");
  let posted = 0;
  for (const platform of platforms) {
    const need = questions.filter(
      (q) => !done.has(`${platform}|${q.id}`) && !pending.has(`${platform}|${q.id}|${week}`),
    );
    if (!need.length) continue;
    await dfs.checkBudget(site.user_id, monthlyBudget(plan), need.length * PAGE_COST, "ai_answers");
    for (let i = 0; i < need.length; i += 100) {
      const batch = need.slice(i, i + 100);
      const body = batch.map((q) => ({
        keyword: q.question.replace(/%/g, "%25").replace(/\+/g, "%2B"),
        location_code: location,
        language_code: "en",
        ...(platform === "chatgpt" ? { force_web_search: true } : {}),
        tag: `${q.id}|${week}`,
      }));
      const { cost, tasks } = await dfs.dfs(postPath(platform), body, f);
      await dfs.recordSpend(site.user_id, cost, "ai_answers");
      for (const [j, t] of tasks.entries()) {
        if (t.status_code !== 20100) continue;
        await exec(
          "INSERT IGNORE INTO ai_tasks (task_id, kind, site_id, question_id, period, posted_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())",
          [t.id, platform, siteId, batch[j]!.id, week],
        );
        posted += 1;
      }
    }
  }
  return posted;
}

// The models each provider offers, kept for a day.
const modelCache = new Map<KnownModel, { at: number; name: string | null }>();

async function modelFor(provider: KnownModel, f: typeof fetch): Promise<string | null> {
  const cached = modelCache.get(provider);
  if (cached && Date.now() - cached.at < 86_400_000) return cached.name;
  const { tasks } = await dfs.dfs(
    `/ai_optimization/${PROVIDER[provider]}/llm_responses/models`,
    undefined,
    f,
  );
  const list = (
    (tasks[0]?.result ?? []) as Array<{
      model_name?: string;
      task_post_supported?: boolean;
    }>
  )
    .filter((m) => m.model_name)
    .map((m) => ({ name: String(m.model_name), taskPost: m.task_post_supported !== false }));
  const name = chooseModel(provider, list);
  modelCache.set(provider, { at: Date.now(), name });
  return name;
}

/** Posts this month's known check for a site (Pro and above), once a month. */
export async function postKnown(siteId: number, f: typeof fetch = fetch): Promise<number> {
  if (!dfs.dfsConfigured()) return 0;
  const site = await siteRow(siteId);
  if (!site) return 0;
  const plan = planFor(site.plan).id;
  if (!knownFor(plan)) return 0;
  const month = new Date().toISOString().slice(0, 7);
  const had = await first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM ai_known WHERE site_id = ? AND month = ?",
    [siteId, month],
  );
  if (Number(had?.n ?? 0) > 0) return 0;
  const pending = await first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM ai_tasks WHERE site_id = ? AND kind LIKE 'k\\_%' AND period = ?",
    [siteId, month],
  );
  if (Number(pending?.n ?? 0) > 0) return 0;
  const terms = await brandTerms(site.user_id, siteId, site.url);
  const first1 = (await questionsFor(siteId))[0]?.question ?? null;
  const questions = knownQuestions(brandName(terms, site.url), siteHost(site.url), first1);
  const { monthlyBudget } = await import("./matrix.server");
  await dfs.checkBudget(
    site.user_id,
    monthlyBudget(plan),
    questions.length * KNOWN_MODELS.length * KNOWN_COST,
    "ai_known",
  );
  let posted = 0;
  for (const provider of KNOWN_MODELS) {
    const model = await modelFor(provider, f).catch(() => null);
    if (!model) continue;
    const { cost, tasks } = await dfs.dfs(
      postPath(`k_${provider}`),
      questions.map((q) => ({
        user_prompt: q.slice(0, 500),
        model_name: model,
        // Web search off: the answer comes from what the model learned in training.
        web_search: false,
        max_output_tokens: 1024,
      })),
      f,
    );
    await dfs.recordSpend(site.user_id, cost, "ai_known");
    for (const [j, t] of tasks.entries()) {
      if (t.status_code !== 20100) continue;
      await exec(
        "INSERT IGNORE INTO ai_tasks (task_id, kind, site_id, period, question, model_name, posted_at) VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())",
        [t.id, `k_${provider}`, siteId, month, questions[j]!, model],
      );
      posted += 1;
    }
  }
  return posted;
}

/** Hourly: post due answers and known checks for sites with questions. */
export async function postDue(batch = 20, f: typeof fetch = fetch): Promise<void> {
  if (!dfs.dfsConfigured()) return;
  const week = weekOf();
  const due = await rows<{ site_id: number }>(
    `SELECT q.site_id FROM ai_questions q
      WHERE NOT EXISTS (SELECT 1 FROM ai_answers a WHERE a.question_id = q.id AND a.week = ?)
        AND NOT EXISTS (SELECT 1 FROM ai_tasks t WHERE t.question_id = q.id AND t.period = ?)
      GROUP BY q.site_id LIMIT ${Math.max(1, Math.floor(batch))}`,
    [week, week],
  );
  for (const d of due) {
    await postAnswers(Number(d.site_id), f).catch((e) =>
      console.warn(`AI answers for site ${d.site_id} not posted:`, (e as Error).message),
    );
  }
  const month = new Date().toISOString().slice(0, 7);
  const known = await rows<{ site_id: number }>(
    `SELECT DISTINCT q.site_id FROM ai_questions q JOIN sites s ON s.id = q.site_id JOIN users u ON u.id = s.user_id
      WHERE u.plan IN ('pro', 'agency', 'enterprise')
        AND NOT EXISTS (SELECT 1 FROM ai_known k WHERE k.site_id = q.site_id AND k.month = ?)
      LIMIT ${Math.max(1, Math.floor(batch))}`,
    [month],
  );
  for (const k of known) {
    await postKnown(Number(k.site_id), f).catch((e) =>
      console.warn(`Known check for site ${k.site_id} not posted:`, (e as Error).message),
    );
  }
}

// ---------- collecting ----------

type TaskRow = {
  task_id: string;
  kind: string;
  site_id: number;
  question_id: number | null;
  period: string;
  question: string;
  model_name: string;
};

/** The model's answer text from an LLM Responses result. */
export function responseText(result: unknown): string {
  const items = ((result as { items?: unknown[] } | null)?.items ?? []) as Array<{
    type?: string;
    sections?: Array<{ text?: string }>;
  }>;
  return items
    .filter((i) => i.type === "message")
    .flatMap((i) => (i.sections ?? []).map((s) => s.text ?? ""))
    .join("\n\n")
    .slice(0, 6000);
}

async function store(task: TaskRow, result: unknown): Promise<void> {
  const site = await siteRow(Number(task.site_id));
  if (!site) return;
  const host = siteHost(site.url);
  const terms = await brandTerms(site.user_id, Number(task.site_id), site.url);
  if (task.kind.startsWith("k_")) {
    const answer = responseText(result);
    await exec(
      `INSERT INTO ai_known (site_id, model, model_name, month, question, knows, answer, fetched_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
        ON DUPLICATE KEY UPDATE model_name = VALUES(model_name), knows = VALUES(knows),
          answer = VALUES(answer), fetched_at = VALUES(fetched_at)`,
      [
        task.site_id,
        task.kind.slice(2),
        task.model_name,
        task.period,
        task.question,
        knowsBrand(answer, terms, host) ? 1 : 0,
        answer,
      ],
    );
    return;
  }
  if (!task.question_id) return;
  const parsed = task.kind === "ai_mode" ? parseAiMode(result) : parseScraper(result);
  const judged = judgeAnswer(parsed, host, terms);
  await exec(
    `INSERT INTO ai_answers (site_id, question_id, platform, week, cited, cite_rank, named, answer, sources, fanout, fetched_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
      ON DUPLICATE KEY UPDATE cited = VALUES(cited), cite_rank = VALUES(cite_rank), named = VALUES(named),
        answer = VALUES(answer), sources = VALUES(sources), fanout = VALUES(fanout), fetched_at = VALUES(fetched_at)`,
    [
      task.site_id,
      task.question_id,
      task.kind,
      task.period,
      judged.cited ? 1 : 0,
      judged.citeRank,
      judged.named ? 1 : 0,
      parsed.answer,
      JSON.stringify(parsed.sources),
      JSON.stringify(parsed.fanout),
    ],
  );
}

/** Hourly: collect finished tasks of every kind. Returns how many were stored. */
export async function collectAi(f: typeof fetch = fetch): Promise<number> {
  if (!dfs.dfsConfigured()) return 0;
  const mine = await rows<TaskRow>("SELECT * FROM ai_tasks");
  if (!mine.length) return 0;
  const byId = new Map(mine.map((t) => [t.task_id, t]));
  let stored = 0;
  for (const kind of [...new Set(mine.map((t) => t.kind))]) {
    let ready: Array<{ id: string }> = [];
    try {
      const r = await dfs.dfs(readyPath(kind), undefined, f);
      ready = (r.tasks[0]?.result ?? []) as Array<{ id: string }>;
    } catch (error) {
      console.warn(`AI ${kind} tasks_ready failed:`, (error as Error).message);
      continue;
    }
    for (const r of ready) {
      const task = byId.get(r.id);
      if (!task) continue;
      try {
        const got = await dfs.dfs(getPath(kind, r.id), undefined, f);
        const t = got.tasks[0];
        if (t && t.status_code === 20000) {
          await store(task, t.result?.[0] ?? null);
          stored += 1;
        } else if (t) {
          console.warn(`AI task ${r.id} (${kind}) returned ${t.status_code}: ${t.status_message}`);
        }
      } catch (error) {
        console.warn(`AI task ${r.id} (${kind}) not collected:`, (error as Error).message);
        continue;
      }
      await exec("DELETE FROM ai_tasks WHERE task_id = ?", [r.id]);
    }
  }
  // Standard tasks finish within 72 hours; anything older is dropped and asked for again.
  await exec("DELETE FROM ai_tasks WHERE posted_at < UTC_TIMESTAMP() - INTERVAL 4 DAY");
  // Twelve weeks of answers and twelve months of known checks are kept.
  await exec("DELETE FROM ai_answers WHERE week < UTC_DATE() - INTERVAL 13 WEEK");
  await exec("DELETE FROM ai_known WHERE fetched_at < UTC_TIMESTAMP() - INTERVAL 13 MONTH");
  return stored;
}

// ---------- reading ----------

export type PlatformCell = {
  status: "cited" | "named" | "absent";
  citeRank: number | null;
  /** Weeks cited out of the weeks answered, last four. */
  citedWeeks: number;
  weeks: number;
};

export type QuestionRow = {
  id: number;
  question: string;
  cells: Partial<Record<Platform, PlatformCell>>;
  /** Sites cited in this week's answers where yours is not. */
  instead: string[];
};

export type AiAnswersState = {
  available: boolean;
  limit: number;
  platforms: Platform[];
  known: boolean;
  siteUrl: string | null;
  country: boolean;
  questions: QuestionRow[];
  suggestions: string[];
  latestWeek: string | null;
  headline: { answers: number; cited: number; named: number } | null;
  trend: Array<{ week: string; answers: number; cited: number }>;
  shareOfVoice: Array<{ domain: string; answers: number; you: boolean; competitor: boolean }>;
  fanout: Array<{ query: string; times: number; planned: boolean }>;
  pending: number;
  canPlan: boolean;
  knownRows: Array<{
    model: KnownModel;
    modelName: string;
    question: string;
    knows: boolean;
    answer: string;
    competitors: string[];
    month: string;
  }>;
};

const parse = <T>(raw: string, fallback: T): T => {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

export async function aiAnswersState(user: User, forSite?: number): Promise<AiAnswersState> {
  const plan = planFor(user.plan).id;
  const limit = QUESTION_LIMIT[plan];
  const empty: AiAnswersState = {
    available: limit > 0,
    limit,
    platforms: platformsFor(plan),
    known: knownFor(plan),
    siteUrl: null,
    country: false,
    questions: [],
    suggestions: [],
    latestWeek: null,
    headline: null,
    trend: [],
    shareOfVoice: [],
    fanout: [],
    pending: 0,
    canPlan: planFor(plan).limits.gapTracker,
    knownRows: [],
  };
  if (!limit) return empty;
  const siteId = forSite ?? (await activeSiteId(user.id));
  if (!siteId) return empty;
  const site = await first<{ url: string }>("SELECT url FROM sites WHERE id = ?", [siteId]);
  if (!site) return empty;
  const host = siteHost(site.url);
  const competitors = await competitorsOf(siteId);
  const questions = await questionsFor(siteId);
  const terms = await brandTerms(user.id, siteId, site.url);

  const answers = await rows<{
    question_id: number;
    platform: Platform;
    week: Date | string;
    cited: number;
    cite_rank: number | null;
    named: number;
    sources: string;
    fanout: string;
  }>(
    `SELECT question_id, platform, week, cited, cite_rank, named, sources, fanout FROM ai_answers
      WHERE site_id = ? AND week >= UTC_DATE() - INTERVAL 12 WEEK ORDER BY week`,
    [siteId],
  );
  const wk = (w: Date | string) => new Date(w).toISOString().slice(0, 10);
  const weeks = [...new Set(answers.map((a) => wk(a.week)))].sort();
  const latestWeek = weeks.at(-1) ?? null;
  const latest = answers.filter((a) => latestWeek && wk(a.week) === latestWeek);
  const lastFour = new Set(weeks.slice(-4));

  const rowsOut: QuestionRow[] = questions.map((q) => {
    const cells: Partial<Record<Platform, PlatformCell>> = {};
    const instead = new Map<string, number>();
    for (const p of platformsFor(plan)) {
      const mine = answers.filter((a) => Number(a.question_id) === q.id && a.platform === p);
      const now = mine.find((a) => latestWeek && wk(a.week) === latestWeek);
      const recent = mine.filter((a) => lastFour.has(wk(a.week)));
      if (!now && !recent.length) continue;
      cells[p] = {
        status: now ? (now.cited ? "cited" : now.named ? "named" : "absent") : "absent",
        citeRank: now?.cite_rank ?? null,
        citedWeeks: recent.filter((a) => a.cited).length,
        weeks: recent.length,
      };
      if (now && !now.cited)
        for (const s of parse<Source[]>(now.sources, []))
          if (!sameSite(s.domain, host)) instead.set(s.domain, (instead.get(s.domain) ?? 0) + 1);
    }
    return {
      id: q.id,
      question: q.question,
      cells,
      instead: [...instead.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([d]) => d),
    };
  });

  const voice = new Map<string, number>();
  for (const a of latest) {
    const domains = new Set(
      parse<Source[]>(a.sources, [])
        .map((s) => s.domain)
        .filter(Boolean),
    );
    for (const d of domains) voice.set(d, (voice.get(d) ?? 0) + 1);
  }
  const isYou = (d: string) => sameSite(d, host);
  const isComp = (d: string) => competitors.some((c) => sameSite(d, c));
  const shareOfVoice = [...voice.entries()]
    .map(([domain, n]) => ({ domain, answers: n, you: isYou(domain), competitor: isComp(domain) }))
    .sort((a, b) => b.answers - a.answers);
  const top = shareOfVoice.slice(0, 10);
  for (const extra of shareOfVoice.slice(10)) if (extra.you || extra.competitor) top.push(extra);
  if (!top.some((t) => t.you)) top.push({ domain: host, answers: 0, you: true, competitor: false });

  const fan = new Map<string, number>();
  for (const a of answers.filter((x) => lastFour.has(wk(x.week))))
    for (const q of parse<string[]>(a.fanout, [])) fan.set(q, (fan.get(q) ?? 0) + 1);
  const planned = new Set(
    (
      await rows<{ k: string }>(
        "SELECT LOWER(focus_keyword) AS k FROM calendar_items WHERE site_id = ? AND focus_keyword <> ''",
        [siteId],
      )
    ).map((r) => r.k),
  );
  const fanout = [...fan.entries()]
    .filter(([q]) => !isBrandedQuery(q, terms))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 25)
    .map(([query, times]) => ({ query, times, planned: planned.has(query) }));

  const pending = await first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM ai_tasks WHERE site_id = ? AND kind NOT LIKE 'k\\_%'",
    [siteId],
  );

  let suggestions: string[] = [];
  if (questions.length < limit) {
    const { latestGapReport } = await import("./reports.server");
    const report = await latestGapReport(user.id, siteId).catch(() => null);
    if (report && report.site.id === siteId)
      suggestions = suggestQuestions(
        report.rows.map((r) => ({ query: r.query, impressions: r.impressions })),
        terms,
        questions.map((q) => q.question),
        12,
      );
  }

  const knownRaw = knownFor(plan)
    ? await rows<{
        model: KnownModel;
        model_name: string;
        question: string;
        knows: number;
        answer: string;
        month: string;
      }>(
        `SELECT model, model_name, question, knows, answer, month FROM ai_known
          WHERE site_id = ? AND month = (SELECT MAX(month) FROM ai_known WHERE site_id = ?)
          ORDER BY FIELD(model, 'chatgpt', 'claude', 'gemini'), id`,
        [siteId, siteId],
      )
    : [];

  return {
    ...empty,
    siteUrl: site.url,
    country: Boolean(await countryOf(siteId)),
    questions: rowsOut,
    suggestions,
    latestWeek,
    headline: latest.length
      ? {
          answers: latest.length,
          cited: latest.filter((a) => a.cited).length,
          named: latest.filter((a) => a.named && !a.cited).length,
        }
      : null,
    trend: weeks.map((w) => {
      const these = answers.filter((a) => wk(a.week) === w);
      return { week: w, answers: these.length, cited: these.filter((a) => a.cited).length };
    }),
    shareOfVoice: top,
    fanout,
    pending: Number(pending?.n ?? 0),
    knownRows: knownRaw.map((k) => ({
      model: k.model,
      modelName: k.model_name,
      question: k.question,
      knows: Boolean(k.knows),
      answer: k.answer,
      competitors: namedCompetitors(k.answer, competitors),
      month: k.month,
    })),
  };
}

function isBrandedQuery(q: string, terms: string[]): boolean {
  const s = q.toLowerCase().replace(/[^a-z0-9]/g, "");
  return terms.some((t) => {
    const x = t.toLowerCase().replace(/[^a-z0-9]/g, "");
    return x.length >= 2 && s.includes(x);
  });
}

/** One answer in full, for the detail view. */
export async function answerDetail(
  user: User,
  questionId: number,
  platform: Platform,
): Promise<{ answer: string; sources: Source[]; fanout: string[]; week: string } | null> {
  const siteId = await activeSiteId(user.id);
  if (!siteId || !QUESTION_LIMIT[planFor(user.plan).id]) return null;
  const row = await first<{ answer: string; sources: string; fanout: string; week: Date | string }>(
    `SELECT a.answer, a.sources, a.fanout, a.week FROM ai_answers a JOIN ai_questions q ON q.id = a.question_id
      WHERE a.question_id = ? AND a.platform = ? AND q.site_id = ? ORDER BY a.week DESC LIMIT 1`,
    [questionId, platform, siteId],
  );
  if (!row) return null;
  return {
    answer: row.answer,
    sources: parse<Source[]>(row.sources, []),
    fanout: parse<string[]>(row.fanout, []),
    week: new Date(row.week).toISOString().slice(0, 10),
  };
}

/** Adds an AI fan-out search to the content plan (Pro and above). */
export async function planFanout(user: User, query: string): Promise<number> {
  const q = cleanQuestion(query).toLowerCase();
  if (!q) throw new AiAnswersError("Choose a search to add.");
  const { addCalendar } = await import("./gaps.server");
  return addCalendar(user, {
    headline: q.charAt(0).toUpperCase() + q.slice(1),
    contentType: "Informational",
    source: "AI answers",
    focusKeyword: q,
    format: "Long-form blog",
    priority: "Long-term",
    status: "Idea",
    angle:
      "AI assistants search for this when answering your tracked questions. Answer it directly, near the top of the page.",
  });
}

/** For reports: answers checked from `from` up to (not including) `to`, and how many cited the site. */
export async function citationsBetween(
  siteId: number,
  from: string,
  to: string,
): Promise<{ answers: number; cited: number }> {
  const r = await first<{ n: number; c: number }>(
    "SELECT COUNT(*) AS n, SUM(cited) AS c FROM ai_answers WHERE site_id = ? AND week >= ? AND week < ?",
    [siteId, from, to],
  );
  return { answers: Number(r?.n ?? 0), cited: Number(r?.c ?? 0) };
}
