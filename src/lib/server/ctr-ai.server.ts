// AI title and meta rewrites for CTR Optimization (SOP-003), on demand, using
// credits. Three options, each checked against the same rules as the editor;
// options that fail get one retry; only what passes is offered. The person
// picks one, can edit it, and saves it as before. Server only.
import { planFor, type PlanId } from "../plans";
import { aiAvailable } from "../ai-credits";
import { checkRewrite } from "../ctr-rules";

export class CtrAiError extends Error {}

type User = { id: number; plan: PlanId };

export type RewriteOption = { title: string; meta: string; angle: string };

const TASK = `Task: write three different rewrites of a page's title and meta description for one Google search, following ForgeXD's CTR Optimization rules. Never mention internal method names or codes.
Rules for every option:
- Title 50 to 60 characters. Every word of the keyword near the front. At least one click trigger: a number, the year, a bracketed note, a question, or a direct benefit. Match the search intent.
- Meta description 140 to 155 characters. The keyword used naturally once. A value statement, not a restatement of the title. End with a call to action that fits the intent: learn, compare, or act.
- No hyphens or dashes between words. Do not copy the current title or a competitor's title.
- Make the three options genuinely different angles.
Return JSON only: {"options": [{"title": "...", "meta": "...", "angle": "a few words on the angle"}]}.`;

function passes(keyword: string, oldTitle: string, oldMeta: string, o: RewriteOption): boolean {
  return checkRewrite({ keyword, oldTitle, oldMeta, newTitle: o.title, newMeta: o.meta }).every(
    (c) => c.pass,
  );
}

function clean(list: unknown): RewriteOption[] {
  const arr = Array.isArray((list as { options?: unknown })?.options)
    ? ((list as { options: unknown[] }).options as Array<Record<string, unknown>>)
    : [];
  return arr
    .filter((o) => typeof o?.["title"] === "string" && typeof o?.["meta"] === "string")
    .map((o) => ({
      title: String(o["title"]).trim().slice(0, 120),
      meta: String(o["meta"]).trim().slice(0, 300),
      angle: typeof o["angle"] === "string" ? String(o["angle"]).slice(0, 80) : "",
    }));
}

/** Titles Google shows now for the keyword, when the tool already has them stored. */
async function serpTitles(siteId: number, keyword: string): Promise<string[]> {
  const { cpcLocation } = await import("./gap-cpc.server");
  const location = await cpcLocation(siteId).catch(() => null);
  if (!location) return [];
  const { freshSerp } = await import("./dataforseo.server");
  for (const device of ["mobile", "desktop"] as const) {
    const serp = await freshSerp(keyword.toLowerCase(), location, device, 30).catch(() => null);
    if (serp?.items.length)
      return serp.items
        .map((i) => (i as { title?: string }).title ?? "")
        .filter(Boolean)
        .slice(0, 10);
  }
  return [];
}

export async function writeRewrites(
  user: User,
  input: {
    keyword: string;
    pageUrl: string;
    oldTitle: string;
    oldMeta: string;
    position?: number | undefined;
    ctr?: number | undefined;
    expectedCtr?: number | null | undefined;
    impressions?: number | undefined;
  },
  f: typeof fetch = fetch,
): Promise<{ options: RewriteOption[]; credits: number }> {
  if (!aiAvailable(planFor(user.plan).id)) throw new CtrAiError("AI rewrites are on paid plans.");
  const keyword = input.keyword.trim().slice(0, 200);
  if (!keyword) throw new CtrAiError("Choose a keyword first.");
  const { claudeConfigured, callClaude, SONNET, parseJson } = await import("./claude.server");
  if (!claudeConfigured()) throw new CtrAiError("AI is not set up yet.");
  const credits = await import("./ai-credits.server");
  await credits.assertCredits(user, "rewrite");
  const { activeSiteId } = await import("./sites.server");
  const siteId = await activeSiteId(user.id);
  const titles = siteId ? await serpTitles(siteId, keyword) : [];
  const facts = [
    `Keyword: ${keyword}`,
    `Page: ${input.pageUrl}`,
    `Current title: ${input.oldTitle || "(not read)"}`,
    `Current meta description: ${input.oldMeta || "(not read)"}`,
    input.position !== undefined
      ? `Average position, last 90 days: ${input.position.toFixed(1)}`
      : "",
    input.ctr !== undefined ? `Click through rate: ${(input.ctr * 100).toFixed(1)}%` : "",
    input.expectedCtr ? `Expected for this position: ${(input.expectedCtr * 100).toFixed(1)}%` : "",
    input.impressions !== undefined ? `Impressions, last 90 days: ${input.impressions}` : "",
    titles.length
      ? `Titles Google shows now for this search:\n${titles.map((t) => `- ${t}`).join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  let cost = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  const run = async (prompt: string) => {
    const r = await callClaude(
      { model: SONNET, task: TASK, prompt, maxTokens: 700, estimateUsd: 0.015 },
      f,
    );
    cost += r.costUsd;
    tokensIn += r.usage.input + r.usage.cacheRead + r.usage.cacheWrite;
    tokensOut += r.usage.output;
    return clean(parseJson(r.text));
  };
  const first = await run(facts);
  let good = first.filter((o) => passes(keyword, input.oldTitle, input.oldMeta, o));
  const failed = first.filter((o) => !passes(keyword, input.oldTitle, input.oldMeta, o));
  // One retry for the options that broke a rule, with what each one broke.
  if (good.length < 3 && failed.length) {
    const notes = failed
      .map((o) => {
        const broken = checkRewrite({
          keyword,
          oldTitle: input.oldTitle,
          oldMeta: input.oldMeta,
          newTitle: o.title,
          newMeta: o.meta,
        })
          .filter((c) => !c.pass)
          .map((c) => `${c.label}: ${c.detail}`)
          .join("; ");
        return `- "${o.title}" / "${o.meta}" broke: ${broken}`;
      })
      .join("\n");
    const fixed = await run(
      `${facts}\n\nThese options broke the rules. Rewrite them so every rule passes, and return them in the same JSON shape:\n${notes}`,
    );
    good = [...good, ...fixed.filter((o) => passes(keyword, input.oldTitle, input.oldMeta, o))];
  }
  const used = await credits.charge(user, "rewrite", cost, { siteId, tokensIn, tokensOut });
  return { options: good.slice(0, 3), credits: used };
}
