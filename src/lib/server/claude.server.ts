// The Claude API, for ForgeXD's AI layer. One place for the call, the rulebook
// (sent first on every call and cached), the cost of each call, and the
// service-wide daily cap (CLAUDE_DAILY_LIMIT_USD). The key lives only in the
// ANTHROPIC_API_KEY environment variable. Server only.
import { exec, first } from "./db.server";
import { costOf, type ModelId, type Usage } from "../ai-credits";
import { RULEBOOK } from "../ai-rulebook";

export class ClaudeError extends Error {}

export const SONNET: ModelId = "claude-sonnet-5-5";
export const HAIKU: ModelId = "claude-haiku-5-5";

export function claudeConfigured(): boolean {
  return Boolean(process.env["ANTHROPIC_API_KEY"]?.trim());
}

function dailyLimit(): number {
  const n = Number(process.env["CLAUDE_DAILY_LIMIT_USD"]);
  return Number.isFinite(n) && n > 0 ? n : 10;
}

async function spentToday(): Promise<number> {
  const r = await first<{ cost: string | number }>(
    "SELECT cost FROM claude_spend WHERE day = UTC_DATE()",
  );
  return Number(r?.cost ?? 0);
}

async function recordSpend(cost: number): Promise<void> {
  await exec(
    "INSERT INTO claude_spend (day, cost) VALUES (UTC_DATE(), ?) ON DUPLICATE KEY UPDATE cost = cost + VALUES(cost)",
    [cost],
  );
}

export type ClaudeResult = { text: string; usage: Usage; costUsd: number; model: ModelId };

export type ClaudeRequest = {
  model: ModelId;
  /** The feature's own instructions, added after the rulebook. */
  task: string;
  /** The data and the question, as one user message. */
  prompt: string;
  maxTokens: number;
  /** Earlier turns for follow-up questions on the same tab. */
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  /** A rough cost for the daily cap check before the call. */
  estimateUsd?: number;
};

/**
 * One call to the Claude API. The rulebook and the feature's instructions go in
 * the system prompt and are cached, so repeated calls pay a fraction for them.
 */
/**
 * No up-front thinking (9 December 2026). Sonnet 5.5 and Haiku 5.5 think by
 * default, and thinking counts toward max_tokens, so short budgets sized for
 * plain answers were spent thinking and replies came back cut off or empty
 * (answers ending mid word, rewrites failing every check, "Nothing to explain").
 * These tasks are short and grounded in data given, so thinking adds cost, not
 * quality. Sonnet 5.5 turns it off with "between_tools" (it rejects "disabled");
 * Haiku 5.5 with "disabled" (it rejects "between_tools"). Both at default effort.
 */
export function thinkingFor(model: ModelId): { type: "between_tools" | "disabled" } {
  return model === SONNET ? { type: "between_tools" } : { type: "disabled" };
}

export async function callClaude(
  req: ClaudeRequest,
  f: typeof fetch = fetch,
): Promise<ClaudeResult> {
  const initial = await callOnce(req, f);
  // A reply cut off by the budget is never used: one retry with twice the room.
  if (initial.stopReason !== "max_tokens") return initial.result;
  console.warn(`Claude reply hit max_tokens (${req.maxTokens}); retrying with more room.`);
  const second = await callOnce({ ...req, maxTokens: req.maxTokens * 2 }, f);
  const result = {
    ...second.result,
    costUsd: initial.result.costUsd + second.result.costUsd,
  };
  if (second.stopReason === "max_tokens")
    throw new ClaudeError("AI could not finish its answer just now. Please try again.");
  return result;
}

/** Estimated cost of calls sent to the provider but not yet recorded. */
let inFlightUsd = 0;

async function callOnce(
  req: ClaudeRequest,
  f: typeof fetch,
): Promise<{ result: ClaudeResult; stopReason: string | null }> {
  const key = process.env["ANTHROPIC_API_KEY"]?.trim();
  if (!key) throw new ClaudeError("AI is not set up yet.");
  const estimate = req.estimateUsd ?? 0.05;
  // Calls still waiting on the provider count too, so a burst of parallel
  // requests cannot all pass the cap before any of them is recorded.
  if ((await spentToday()) + inFlightUsd + estimate > dailyLimit()) {
    const { alert } = await import("./mail.server");
    await alert(
      "claude_daily_cap",
      "AI hit the daily spending cap",
      `Today's AI spend reached the $${dailyLimit()} cap (CLAUDE_DAILY_LIMIT_USD). AI features continue tomorrow.`,
    );
    throw new ClaudeError("AI has reached today's limit. It continues tomorrow.");
  }
  inFlightUsd += estimate;
  try {
    const response = await f("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: req.model,
        max_tokens: req.maxTokens,
        thinking: thinkingFor(req.model),
        system: [
          { type: "text", text: RULEBOOK, cache_control: { type: "ephemeral" } },
          { type: "text", text: req.task, cache_control: { type: "ephemeral" } },
        ],
        messages: [...(req.history ?? []), { role: "user", content: req.prompt }],
      }),
    });
    const body = (await response.json().catch(() => ({}))) as {
      content?: Array<{ type: string; text?: string }>;
      stop_reason?: string | null;
      usage?: {
        input_tokens?: number;
        output_tokens?: number;
        cache_creation_input_tokens?: number;
        cache_read_input_tokens?: number;
      };
      error?: { message?: string };
    };
    if (!response.ok) {
      console.warn("Claude API error:", response.status, body.error?.message);
      throw new ClaudeError(
        response.status === 429 || response.status === 529
          ? "AI is busy right now. Please try again in a minute."
          : "AI could not answer just now. Please try again.",
      );
    }
    const usage: Usage = {
      input: body.usage?.input_tokens ?? 0,
      output: body.usage?.output_tokens ?? 0,
      cacheWrite: body.usage?.cache_creation_input_tokens ?? 0,
      cacheRead: body.usage?.cache_read_input_tokens ?? 0,
    };
    const costUsd = costOf(req.model, usage);
    await recordSpend(costUsd);
    if (body.stop_reason === "refusal")
      throw new ClaudeError("AI could not answer that one. Please rephrase and try again.");
    const text = (body.content ?? [])
      .filter((c) => c.type === "text")
      .map((c) => c.text ?? "")
      .join("")
      .trim();
    return {
      result: { text, usage, costUsd, model: req.model },
      stopReason: body.stop_reason ?? null,
    };
  } finally {
    inFlightUsd -= estimate;
  }
}

/** Pulls the first JSON object or array out of a reply (answers are asked for as JSON). */
export function parseJson<T>(text: string): T | null {
  const start = text.search(/[[{]/);
  if (start < 0) return null;
  const open = text[start]!;
  const close = open === "{" ? "}" : "]";
  const end = text.lastIndexOf(close);
  if (end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}

/** Takes hyphens used as dashes and em dashes out of prose (Ndumiso's writing rule). */
export function noDashes(text: string): string {
  return text
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/\s+-\s+/g, ", ")
    .replace(/,\s*,/g, ",");
}
