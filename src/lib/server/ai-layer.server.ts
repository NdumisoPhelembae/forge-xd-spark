// Built-in AI reads (part of every paid plan, no credits; Ndumiso, 5 December 2026):
// - Cannibalisation: for searches on Watch, reads both pages and says what each
//   is for and how to tell them apart. The verdict itself stays with the code.
// - Social listening: the week's questions grouped into themes with a content
//   angle, and competitors' 1 and 2 star reviews grouped into pain points.
// - Reports: a short summary at the top of the 1, 3, 6 and 12 month report.
// Each read is saved with a hash of what it was written from and redone only
// when that changes (and not sooner than its refresh period). The cheaper model
// writes them. Server only.
import { createHash } from "node:crypto";
import { exec, first } from "./db.server";
import { activeSiteId } from "./sites.server";
import { planFor, type PlanId } from "../plans";
import { aiAvailable } from "../ai-credits";
import {
  cleanWatchRead,
  digestText,
  groupsFromIds,
  noDash,
  pageDigest,
  type Grouped,
  type ReportSummary,
  type WatchRead,
} from "../ai-layer";

type User = { id: number; plan: PlanId };
type Fetcher = typeof fetch;
type PageFetcher = (
  url: string,
  opts: { checkOgImage?: boolean },
) => Promise<{ ok: true; html: string; url: string } | { ok: false; error?: string }>;

export const hashOf = (v: unknown) =>
  createHash("sha256")
    .update(typeof v === "string" ? v : JSON.stringify(v))
    .digest("hex");

/** The saved read, when there is one. */
export async function savedRead<T>(
  siteId: number,
  kind: string,
  subject: string,
): Promise<{ hash: string; value: T; writtenAt: string } | null> {
  const r = await first<{ data_hash: string; text: string; written_at: Date | string }>(
    "SELECT data_hash, text, written_at FROM ai_reads WHERE site_id = ? AND kind = ? AND subject = ?",
    [siteId, kind, subject.slice(0, 190)],
  );
  if (!r) return null;
  try {
    return {
      hash: r.data_hash,
      value: JSON.parse(r.text) as T,
      writtenAt: new Date(r.written_at).toISOString(),
    };
  } catch {
    return null;
  }
}

export async function saveRead(
  siteId: number,
  kind: string,
  subject: string,
  hash: string,
  value: unknown,
): Promise<void> {
  await exec(
    `INSERT INTO ai_reads (site_id, kind, subject, data_hash, text, written_at)
      VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())
      ON DUPLICATE KEY UPDATE data_hash = VALUES(data_hash), text = VALUES(text), written_at = VALUES(written_at)`,
    [siteId, kind, subject.slice(0, 190), hash, JSON.stringify(value)],
  );
}

/** Whether built-in AI runs for this account: a paid plan and the key set. */
export async function aiOn(user: User): Promise<boolean> {
  if (!aiAvailable(planFor(user.plan).id)) return false;
  const { claudeConfigured } = await import("./claude.server");
  return claudeConfigured();
}

const busy = new Set<string>();

/**
 * The saved read when its data is unchanged, or younger than `minHours`;
 * otherwise writes a new one. Two requests for the same read never run together.
 */
async function cached<T>(
  siteId: number,
  kind: string,
  subject: string,
  hash: string,
  minHours: number,
  write: () => Promise<T | null>,
): Promise<{ value: T | null; writtenAt: string | null; pending: boolean }> {
  const saved = await savedRead<T>(siteId, kind, subject);
  if (
    saved &&
    (saved.hash === hash || Date.now() - Date.parse(saved.writtenAt) < minHours * 3_600_000)
  )
    return { value: saved.value, writtenAt: saved.writtenAt, pending: false };
  const key = `${siteId}|${kind}|${subject}`;
  if (busy.has(key))
    return { value: saved?.value ?? null, writtenAt: saved?.writtenAt ?? null, pending: true };
  busy.add(key);
  try {
    const value = await write();
    if (!value)
      return { value: saved?.value ?? null, writtenAt: saved?.writtenAt ?? null, pending: false };
    await saveRead(siteId, kind, subject, hash, value);
    return { value, writtenAt: new Date().toISOString(), pending: false };
  } finally {
    busy.delete(key);
  }
}

// ---------------------------------------------------------------------------
// Cannibalisation Watch reads.

const WATCH_TASK = `Task: two pages of the same website both rank for one Google search, and the tool cannot yet tell from Google's results whether they compete. Read both pages and judge what each one is for.
Return JSON only: {"pages": [{"url": "...", "intent": "one sentence: the question this page answers, and for whom"}], "same": "same" | "different" | "unclear", "why": "one or two sentences", "action": "one or two sentences"}.
"same" means a searcher would be equally happy with either page. Then the action says which page should own the search (the one with the stronger match), and that the other should be merged into it with a 301 redirect or re-angled. "different" means they answer different questions. Then the action says how to make the difference obvious to Google: a sharper title or H1 on one page, and a link between them. Use "unclear" when the pages are too thin to judge, and say what is missing. Base everything on the page text given; do not guess what a page says.`;

/** Watch reads are redone at most every 30 days, unless the pages change. */
const WATCH_DAYS = 30;
const WATCH_BATCH = 5;

async function readWatch(
  user: User,
  siteId: number,
  query: string,
  f: Fetcher,
  fetchPage: PageFetcher,
): Promise<{ value: WatchRead | null; writtenAt: string | null; pending: boolean }> {
  const none = { value: null, writtenAt: null, pending: false };
  const { latestCannibalisation } = await import("./cannibal.server");
  const { contenders } = await import("../cannibalisation");
  const result = await latestCannibalisation(user.id, siteId);
  const group = result?.groups.find((g) => g.query.toLowerCase() === query.toLowerCase());
  if (!group || group.verdict !== "watch") return none;
  const pair = contenders(group);
  if (!pair) return none;
  const urls: [string, string] = [pair[0].page, pair[1].page];
  return cached(
    siteId,
    "watch",
    group.query.toLowerCase(),
    hashOf(urls),
    WATCH_DAYS * 24,
    async () => {
      const pages = await Promise.all(
        urls.map(async (u) => {
          const p = await fetchPage(u, { checkOgImage: false }).catch(() => null);
          return p?.ok ? pageDigest(p.html, u) : null;
        }),
      );
      if (!pages[0] || !pages[1]) return null;
      const { callClaude, HAIKU, parseJson } = await import("./claude.server");
      const facts = pair
        .map(
          (p, i) =>
            `Page ${i + 1}, position ${p.position.toFixed(1)} for this search${p.mainQuery ? `; the search it earns the most from: "${p.mainQuery}"` : ""}\n${digestText(pages[i]!)}`,
        )
        .join("\n\n");
      const r = await callClaude(
        {
          model: HAIKU,
          task: WATCH_TASK,
          prompt: `The search: "${group.query}"\n\n${facts}`,
          maxTokens: 500,
          estimateUsd: 0.004,
        },
        f,
      );
      return cleanWatchRead(parseJson(r.text), urls);
    },
  );
}

/**
 * AI reads for searches on Watch: saved ones straight away, and new ones for
 * at most five searches per call, written side by side.
 */
export async function watchReads(
  user: User,
  queries: string[],
  f: Fetcher = fetch,
  fetchPage?: PageFetcher,
): Promise<{ available: boolean; reads: Record<string, WatchRead | null> }> {
  if (!(await aiOn(user))) return { available: false, reads: {} };
  const siteId = await activeSiteId(user.id);
  if (!siteId) return { available: true, reads: {} };
  const page =
    fetchPage ?? ((await import("../page-fetch.server")).fetchPublicPage as unknown as PageFetcher);
  const list = [...new Set(queries.map((q) => q.trim().toLowerCase()).filter(Boolean))].slice(
    0,
    WATCH_BATCH,
  );
  const reads: Record<string, WatchRead | null> = {};
  await Promise.all(
    list.map(async (q) => {
      reads[q] = (await readWatch(user, siteId, q, f, page).catch(() => ({ value: null }))).value;
    }),
  );
  return { available: true, reads };
}

// ---------------------------------------------------------------------------
// Social listening: question themes and competitors' pain points.

export type Question = { id: number; title: string; url: string; domain: string };
export type PainReview = { id: number; text: string; rating: number | null; source: string };

const THEMES_TASK = `Task: group the questions people asked on forums this month into themes, and give each theme a content angle.
Return JSON only: {"groups": [{"title": "the theme in a few words", "ids": [question ids], "angle": "one sentence content angle"}]}.
Use the angle formula: who is asking, plus their specific pain, plus the honest answer competitors avoid. Only group questions that really share a theme; a theme needs at least 2 questions. Leave one-off questions out. Use only the ids given.`;

const PAIN_TASK = `Task: these are 1 and 2 star reviews of one competitor. Group them by what went wrong for the customer.
Return JSON only: {"groups": [{"title": "the complaint in a few words", "ids": [review ids], "angle": "one sentence: what a business could show or promise on its own site to win these customers"}]}.
A group needs at least 2 reviews. Leave one-off complaints out. Use only the ids given. Do not repeat personal details from the reviews.`;

const THEME_DAYS = 7;

export type ListeningReads = {
  available: boolean;
  themes: Array<Grouped<Question>>;
  pain: Array<{ competitor: string; groups: Array<Grouped<PainReview>> }>;
  writtenAt: string | null;
};

export async function listeningReads(user: User, f: Fetcher = fetch): Promise<ListeningReads> {
  const empty: ListeningReads = { available: false, themes: [], pain: [], writtenAt: null };
  if (!(await aiOn(user))) return empty;
  const siteId = await activeSiteId(user.id);
  if (!siteId) return { ...empty, available: true };
  const { listeningState } = await import("./listening.server");
  const state = await listeningState(user, siteId);
  if (!state.available || !state.seats.on) return empty;
  const { callClaude, HAIKU, parseJson } = await import("./claude.server");

  const questions: Question[] = state.questions
    .slice(0, 80)
    .map((q) => ({ id: q.id, title: q.title, url: q.url, domain: q.domain }));
  const themes =
    questions.length >= 4
      ? await cached(
          siteId,
          "themes",
          "questions",
          hashOf(questions.map((q) => q.id).sort()),
          THEME_DAYS * 24,
          async () => {
            const r = await callClaude(
              {
                model: HAIKU,
                task: THEMES_TASK,
                prompt: questions.map((q) => `${q.id}: ${q.title}`).join("\n"),
                maxTokens: 900,
                estimateUsd: 0.004,
              },
              f,
            );
            const groups = groupsFromIds(parseJson(r.text), questions, { max: 6 });
            return groups.length ? groups : null;
          },
        )
      : { value: null, writtenAt: null };

  const byCompetitor = new Map<string, PainReview[]>();
  for (const r of state.painPoints) {
    if (!r.text) continue;
    const list = byCompetitor.get(r.subject) ?? [];
    list.push({ id: r.id, text: r.text.slice(0, 600), rating: r.rating, source: r.source });
    byCompetitor.set(r.subject, list);
  }
  const pain: ListeningReads["pain"] = [];
  let painAt: string | null = null;
  await Promise.all(
    [...byCompetitor.entries()]
      .filter(([, list]) => list.length >= 3)
      .slice(0, 5)
      .map(async ([competitor, list]) => {
        const read = await cached(
          siteId,
          "pain",
          competitor.toLowerCase(),
          hashOf(list.map((r) => r.id).sort()),
          THEME_DAYS * 24,
          async () => {
            const r = await callClaude(
              {
                model: HAIKU,
                task: PAIN_TASK,
                prompt: list.map((x) => `${x.id}: ${x.text.replace(/\s+/g, " ")}`).join("\n"),
                maxTokens: 800,
                estimateUsd: 0.004,
              },
              f,
            );
            const groups = groupsFromIds(parseJson(r.text), list, { max: 4 });
            return groups.length ? groups : null;
          },
        ).catch(() => ({ value: null, writtenAt: null }));
        if (read.value?.length) {
          pain.push({ competitor, groups: read.value });
          if (read.writtenAt && (!painAt || read.writtenAt > painAt)) painAt = read.writtenAt;
        }
      }),
  );
  pain.sort((a, b) => a.competitor.localeCompare(b.competitor));
  return {
    available: true,
    themes: themes.value ?? [],
    pain,
    writtenAt: themes.writtenAt ?? painAt,
  };
}

// ---------------------------------------------------------------------------
// Report summaries.

const SUMMARY_TASK = `Task: write the summary at the top of a client SEO report, for a business owner.
Return JSON only: {"headline": "one sentence: the single most important result of the period", "points": ["one sentence each, at most 4"]}.
Cover: how search performance moved and why, if the report shows a reason (work done, a Google update, pages that gained or lost); and what comes next. Use only the facts given, with figures exactly as written there. If a comparison is not given, do not make one.`;

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
function change(now: number, before: number): string {
  if (!before) return "";
  const c = (now - before) / before;
  return `${c >= 0 ? "up" : "down"} ${Math.abs(c * 100).toFixed(0)}%`;
}

/** The report's facts as text, figures written the way the report shows them. */
export function reportFacts(r: import("./monthly-report.server").MonthlyReport): string | null {
  if (!r.now || !r.month) return null;
  const n = r.now;
  const lines = [
    `Site: ${r.siteUrl}`,
    `Period: ${r.span === 1 ? r.month : `${r.from} to ${r.month}`} (${r.span} month${r.span === 1 ? "" : "s"})`,
    `Clicks from Google: ${fmt(n.clicks)}${r.previous ? `, ${change(n.clicks, r.previous.clicks)} on the period before (${fmt(r.previous.clicks)})` : ""}${r.lastYear ? `, ${change(n.clicks, r.lastYear.clicks)} on a year ago (${fmt(r.lastYear.clicks)})` : ""}`,
    `Impressions: ${fmt(n.impressions)}${r.previous ? `, ${change(n.impressions, r.previous.impressions)} on the period before (${fmt(r.previous.impressions)})` : ""}`,
    `Click through rate: ${pct(n.ctr)}${r.previous ? ` (period before: ${pct(r.previous.ctr)})` : ""}`,
    `Average position: ${n.position.toFixed(1)}${r.previous ? ` (period before: ${r.previous.position.toFixed(1)})` : ""}`,
  ];
  if (r.did.length)
    lines.push(
      `Work done (${r.did.length}):\n${r.did
        .slice(0, 12)
        .map((d) => `- ${d.title}`)
        .join("\n")}`,
    );
  if (r.gained.length)
    lines.push(
      `Pages that gained clicks a month:\n${r.gained.map((g) => `- ${g.page}: ${fmt(g.before)} to ${fmt(g.after)}`).join("\n")}`,
    );
  if (r.lost.length)
    lines.push(
      `Pages that lost clicks a month:\n${r.lost.map((g) => `- ${g.page}: ${fmt(g.before)} to ${fmt(g.after)}`).join("\n")}`,
    );
  if (r.updates.length)
    lines.push(
      `Google updates:\n${r.updates.map((u) => `- ${u.title}, from ${u.begin}${u.sentence ? `: ${u.sentence}` : ""}`).join("\n")}`,
    );
  if (r.ai)
    lines.push(
      `AI answers checked: ${fmt(r.ai.now.answers)}, citing the site ${fmt(r.ai.now.cited)} times (period before: ${fmt(r.ai.before.cited)} of ${fmt(r.ai.before.answers)})`,
    );
  if (r.next.length)
    lines.push(
      `Next:\n${r.next
        .slice(0, 5)
        .map((x) => `- ${x.title}`)
        .join("\n")}`,
    );
  return lines.join("\n");
}

export function cleanSummary(
  raw: unknown,
  facts: string,
  grounded: (t: string, d: string) => boolean,
): ReportSummary | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const headline = typeof r["headline"] === "string" ? noDash(r["headline"]).slice(0, 260) : "";
  if (!headline || !grounded(headline, facts)) return null;
  const points = (Array.isArray(r["points"]) ? r["points"] : [])
    .filter((p): p is string => typeof p === "string")
    .map((p) => noDash(p).slice(0, 320))
    .filter((p) => p && grounded(p, facts))
    .slice(0, 4);
  return { headline, points };
}

export async function reportSummary(
  user: User,
  month: string | null,
  span: 1 | 3 | 6 | 12,
  f: Fetcher = fetch,
): Promise<{ available: boolean; summary: ReportSummary | null; pending: boolean }> {
  if (!(await aiOn(user))) return { available: false, summary: null, pending: false };
  const { monthlyReport } = await import("./monthly-report.server");
  const report = await monthlyReport(user, month, span);
  const facts = reportFacts(report);
  const siteId = await activeSiteId(user.id);
  if (!facts || !siteId) return { available: true, summary: null, pending: false };
  const { numbersGrounded } = await import("./insight.server");
  const { callClaude, HAIKU, parseJson } = await import("./claude.server");
  const read = await cached<ReportSummary>(
    siteId,
    "report",
    `${report.span}:${report.month}`,
    hashOf(facts),
    0,
    async () => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const r = await callClaude(
          {
            model: HAIKU,
            task: SUMMARY_TASK,
            prompt: `${facts}${attempt ? "\n\nYour last answer used a figure that is not in these facts. Use only figures written above." : ""}`,
            maxTokens: 500,
            estimateUsd: 0.004,
          },
          f,
        );
        const s = cleanSummary(parseJson(r.text), facts, numbersGrounded);
        if (s) return s;
      }
      return null;
    },
  );
  return { available: true, summary: read.value, pending: read.pending };
}
