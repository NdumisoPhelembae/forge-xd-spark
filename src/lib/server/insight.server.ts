// The intelligence layer on each tab (Ndumiso, 5 December 2026):
// - "What this means for you": built in, no credits. Written from the tab's own
//   computed data (the connector's summary of that tab), once per data change
//   and at most once a day per tab, then saved.
// - "Ask about this": a question about the tab, answered from that tab's data
//   only, using credits.
// The AI explains the numbers; code works them out. Every figure in an
// explanation is checked against the data, and anything not found is dropped.
// Server only.
import { createHash } from "node:crypto";
import { exec, first } from "./db.server";
import { activeSiteId } from "./sites.server";
import { planFor, type PlanId } from "../plans";
import { aiAvailable } from "../ai-credits";
import { noDashes } from "./claude.server";

export class InsightError extends Error {}

type User = { id: number; plan: PlanId; email?: string; name?: string | null };

/** Each tab and the connector summary that holds its data. */
export const TAB_TOOL: Record<string, string> = {
  progress: "progress",
  gap: "visibility_gap",
  opportunities: "opportunities",
  landing: "analytics",
  matrix: "competitors",
  cannibal: "cannibalisation",
  updates: "google_updates",
  ctr: "ctr_tests",
  aianswers: "ai_answers",
  aivisits: "analytics",
  mentions: "social_listening",
  reviews: "social_listening",
  listening: "social_listening",
  backlinks: "backlinks",
  audit: "site_audit",
  changes: "page_changes",
};

export const TAB_LABEL: Record<string, string> = {
  progress: "Progress",
  gap: "Visibility Gap",
  opportunities: "Opportunities",
  landing: "Landing pages",
  matrix: "Competitors",
  cannibal: "Cannibalisation",
  updates: "Google updates",
  ctr: "CTR Optimization",
  aianswers: "AI answers",
  aivisits: "AI visits",
  mentions: "Mentions",
  reviews: "Reviews",
  listening: "Listening log",
  backlinks: "Backlinks",
  audit: "Site audit",
  changes: "Page changes",
};

const MAX_DATA = 24_000;
const MIN_HOURS = 24;

/** The tab's data, as the connector gives it, trimmed to a safe size. */
async function tabData(user: User, tab: string): Promise<string | null> {
  const tool = TAB_TOOL[tab];
  if (!tool) return null;
  const { callTool } = await import("./mcp.server");
  const r = (await callTool(user as never, tool, {})) as {
    isError?: boolean;
    structuredContent?: unknown;
  };
  if (r.isError || !r.structuredContent) return null;
  const json = JSON.stringify(r.structuredContent);
  return json.length > MAX_DATA ? `${json.slice(0, MAX_DATA)}… (cut for length)` : json;
}

/** Numbers in a text, as they would appear in the data (commas and percent signs removed). */
export function numbersIn(text: string): string[] {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? [])
    .map((n) => n.replace(/,/g, ""))
    .filter((n) => n.length > 0);
}

/**
 * Whether every number in a text appears in the data as a whole number (not
 * inside a longer one). Small counting words (1 to 12) and years are allowed,
 * since sentences need them.
 */
export function numbersGrounded(text: string, data: string): boolean {
  const known = new Set(numbersIn(data).map((n) => Number(n)));
  return numbersIn(text).every((n) => {
    const v = Number(n);
    if (Number.isInteger(v) && v >= 0 && v <= 12) return true;
    if (/^20\d\d$/.test(n)) return true;
    return known.has(v);
  });
}

export type Insight = {
  headline: string;
  points: Array<{ title: string; detail: string }>;
  next: string;
};

const INSIGHT_TASK = (
  label: string,
) => `Task: write "What this means for you" for the ${label} tab of the tool.
Return JSON only, in this shape: {"headline": "one sentence, the single most important thing", "points": [{"title": "a few words", "detail": "one or two sentences"}], "next": "the one thing to do first, as an instruction"}.
Give at most 3 points, most important first. Use only figures that appear in the data. If the data shows nothing has been checked yet, or there is nothing to act on, say so in the headline and give no points.`;

function cleanInsight(raw: Insight | null, data: string): Insight | null {
  if (!raw || typeof raw.headline !== "string") return null;
  const points = (Array.isArray(raw.points) ? raw.points : [])
    .filter((p) => p && typeof p.title === "string" && typeof p.detail === "string")
    .map((p) => ({
      title: noDashes(p.title).slice(0, 80),
      detail: noDashes(p.detail).slice(0, 400),
    }))
    .filter((p) => numbersGrounded(`${p.title} ${p.detail}`, data))
    .slice(0, 3);
  const headline = noDashes(raw.headline).slice(0, 240);
  const next = typeof raw.next === "string" ? noDashes(raw.next).slice(0, 240) : "";
  if (!numbersGrounded(headline, data)) return null;
  return { headline, points, next: numbersGrounded(next, data) ? next : "" };
}

const busy = new Set<string>();

/** The saved explanation for a tab, writing a new one when its data has changed. */
export async function insightFor(
  user: User,
  tab: string,
  f: typeof fetch = fetch,
): Promise<{ insight: Insight | null; writtenAt: string | null; pending: boolean }> {
  const empty = { insight: null, writtenAt: null, pending: false };
  if (!aiAvailable(planFor(user.plan).id) || !TAB_TOOL[tab]) return empty;
  const { claudeConfigured, callClaude, HAIKU, parseJson } = await import("./claude.server");
  if (!claudeConfigured()) return empty;
  const siteId = await activeSiteId(user.id);
  if (!siteId) return empty;
  const saved = await first<{ data_hash: string; text: string; written_at: Date | string }>(
    "SELECT data_hash, text, written_at FROM ai_insights WHERE site_id = ? AND tab = ?",
    [siteId, tab],
  );
  const data = await tabData(user, tab);
  if (!data) return empty;
  const hash = createHash("sha256").update(data).digest("hex");
  const parsed = (t: string) => {
    try {
      return JSON.parse(t) as Insight;
    } catch {
      return null;
    }
  };
  const writtenAt = saved ? new Date(saved.written_at).toISOString() : null;
  const fresh =
    saved &&
    (saved.data_hash === hash ||
      Date.now() - new Date(saved.written_at).getTime() < MIN_HOURS * 3_600_000);
  if (fresh) return { insight: parsed(saved.text), writtenAt, pending: false };
  const key = `${siteId}:${tab}`;
  if (busy.has(key))
    return { insight: saved ? parsed(saved.text) : null, writtenAt, pending: true };
  busy.add(key);
  try {
    let insight: Insight | null = null;
    for (let attempt = 0; attempt < 2 && !insight; attempt += 1) {
      const r = await callClaude(
        {
          model: HAIKU,
          task: INSIGHT_TASK(TAB_LABEL[tab] ?? tab),
          prompt: `The site: ${(await first<{ url: string }>("SELECT url FROM sites WHERE id = ?", [siteId]))?.url ?? ""}\nThe tab's data:\n${data}${attempt ? "\n\nYour last answer used a figure that is not in the data. Use only figures that appear above." : ""}`,
          maxTokens: 600,
          estimateUsd: 0.005,
        },
        f,
      );
      insight = cleanInsight(parseJson<Insight>(r.text), data);
    }
    if (!insight) return { insight: saved ? parsed(saved.text) : null, writtenAt, pending: false };
    await exec(
      `INSERT INTO ai_insights (site_id, tab, data_hash, text, written_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())
        ON DUPLICATE KEY UPDATE data_hash = VALUES(data_hash), text = VALUES(text), written_at = VALUES(written_at)`,
      [siteId, tab, hash, JSON.stringify(insight)],
    );
    return { insight, writtenAt: new Date().toISOString(), pending: false };
  } finally {
    busy.delete(key);
  }
}

const ASK_TASK = (
  label: string,
) => `Task: answer the person's question about the ${label} tab of the tool, using only that tab's data below.
Answer in plain text, at most 180 words, most useful part first. If the data cannot answer it, say what is missing and where in the tool it might be found. Quote figures exactly as they appear in the data.`;

export type Turn = { role: "user" | "assistant"; content: string };

/** "Ask about this": answers from the tab's data only, and charges the credits used. */
export async function askTab(
  user: User,
  tab: string,
  question: string,
  history: Turn[],
  f: typeof fetch = fetch,
): Promise<{ answer: string; credits: number }> {
  if (!aiAvailable(planFor(user.plan).id)) throw new InsightError("AI features are on paid plans.");
  if (!TAB_TOOL[tab]) throw new InsightError("Questions are not available on this tab.");
  const q = question.trim().slice(0, 500);
  if (q.length < 3) throw new InsightError("Write a question first.");
  const { claudeConfigured, callClaude, SONNET } = await import("./claude.server");
  if (!claudeConfigured()) throw new InsightError("AI is not set up yet.");
  const credits = await import("./ai-credits.server");
  await credits.assertCredits(user, "ask");
  const data = await tabData(user, tab);
  if (!data) throw new InsightError("This tab has no data to ask about yet.");
  // Only the last few turns, trimmed, so a long conversation cannot grow without bound.
  const past = history
    .filter((t) => (t.role === "user" || t.role === "assistant") && typeof t.content === "string")
    .slice(-4)
    .map((t) => ({ role: t.role, content: t.content.slice(0, 1200) }));
  const r = await callClaude(
    {
      model: SONNET,
      task: `${ASK_TASK(TAB_LABEL[tab] ?? tab)}\n\nThe tab's data:\n${data}`,
      prompt: q,
      history: past,
      maxTokens: 450,
      estimateUsd: 0.03,
    },
    f,
  );
  const siteId = await activeSiteId(user.id);
  const used = await credits.charge(user, "ask", r.costUsd, {
    siteId,
    tokensIn: r.usage.input + r.usage.cacheRead + r.usage.cacheWrite,
    tokensOut: r.usage.output,
  });
  return { answer: noDashes(r.text), credits: used };
}
