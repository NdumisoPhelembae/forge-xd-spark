// AI write-ups people ask for, paid with credits (Ndumiso, 5 December 2026):
// - Brief write-up: turns a content brief into an H1, opening, outline and
//   questions to answer, ready for a writer.
// - Why they're cited and you're not: reads an AI answer, the pages it cited
//   and, if chosen, your own page, and says what to change.
// - Review reply: a calm reply draft to one of your negative reviews.
// Each is saved once written, so opening it again costs nothing. The credits
// charged are what the call actually cost, never more than the feature's
// ceiling, and nothing is charged when the AI fails. Server only.
import { first } from "./db.server";
import { activeSiteId } from "./sites.server";
import { planFor, type PlanId } from "../plans";
import { aiAvailable } from "../ai-credits";
import {
  briefMarkdownFromWriteup,
  cleanBriefWriteup,
  cleanWhyCited,
  digestText,
  noDash,
  pageDigest,
  type BriefWriteup,
  type WhyCited,
} from "../ai-layer";
import { hashOf, saveRead, savedRead } from "./ai-layer.server";

export class WriteupError extends Error {}

type User = { id: number; plan: PlanId };
type PageFetcher = (
  url: string,
  opts: { checkOgImage?: boolean },
) => Promise<{ ok: true; html: string; url: string } | { ok: false; error?: string }>;

async function ready(user: User, feature: "brief" | "why_cited" | "review_reply") {
  if (!aiAvailable(planFor(user.plan).id)) throw new WriteupError("AI features are on paid plans.");
  const claude = await import("./claude.server");
  if (!claude.claudeConfigured()) throw new WriteupError("AI is not set up yet.");
  const siteId = await activeSiteId(user.id);
  if (!siteId) throw new WriteupError("Choose a site first.");
  const credits = await import("./ai-credits.server");
  return { claude, credits, siteId, feature };
}

async function defaultFetcher(): Promise<PageFetcher> {
  return (await import("../page-fetch.server")).fetchPublicPage as unknown as PageFetcher;
}

const hostOf = (url: string) =>
  url
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0]!
    .toLowerCase();

// ---------------------------------------------------------------------------
// Brief write-up.

const BRIEF_TASK = `Task: turn a content brief into a writer's plan for one article or page.
Return JSON only: {"h1": "...", "angle": "one sentence: what makes this page better than the pages ranking now", "intro": "the opening paragraph, 2 to 4 sentences, that answers the search straight away", "outline": [{"heading": "...", "level": 2 or 3, "covers": "one or two sentences on what this section must say"}], "faqs": ["questions to answer on the page"]}.
Rules: put the keyword, or a close variant, in the H1 and in 30% to 75% of the H2 and H3 headings. Cover every topic in "mustCover". Use "fewCover" and "unanswered" as the room to go deeper than the ranking pages. Turn "unanswered" and "questions" into FAQs. If "yourPage" is set, plan an update of that page, not a new one, and say so in the angle. Aim the outline at the word target, without stating word counts per section. Write the intro in plain words, no hype. Never use hyphens or dashes as punctuation. Do not copy headings from the ranking pages word for word.`;

export async function briefWriteup(
  user: User,
  briefId: number,
  f: typeof fetch = fetch,
): Promise<{ writeup: BriefWriteup; markdown: string; credits: number }> {
  const { claude, credits, siteId } = await ready(user, "brief");
  const { briefsFor } = await import("./brief.server");
  const brief = (await briefsFor(siteId)).find((b) => b.id === briefId);
  if (!brief || brief.status !== "ready" || !brief.brief)
    throw new WriteupError("This brief is not ready yet.");
  const b = brief.brief;
  const subject = String(briefId);
  const data = JSON.stringify({
    keyword: b.keyword,
    intent: b.intent,
    country: b.country,
    yourPage: b.yourPage,
    wordTarget: b.wordTarget,
    mustCover: b.mustCover,
    fewCover: b.fewCover,
    unanswered: b.unanswered,
    questions: b.questions,
    aiOverview: b.aiOverview,
    rankingPages: b.pages.map((p) => ({
      rank: p.rank,
      title: p.title,
      headings: p.headings.slice(0, 20),
    })),
    internalLinks: b.links,
  });
  const hash = hashOf(data);
  const saved = await savedRead<BriefWriteup>(siteId, "brief", subject);
  if (saved && saved.hash === hash)
    return {
      writeup: saved.value,
      markdown: briefMarkdownFromWriteup(b.keyword, saved.value),
      credits: 0,
    };
  await credits.assertCredits(user, "brief");
  const { numbersGrounded } = await import("./insight.server");
  let cost = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  let writeup: BriefWriteup | null = null;
  for (let attempt = 0; attempt < 2 && !writeup; attempt += 1) {
    const r = await claude.callClaude(
      {
        model: claude.SONNET,
        task: BRIEF_TASK,
        prompt: `The brief:\n${data}${attempt ? "\n\nYour last answer was incomplete or used a figure that is not in the brief. Return the full JSON, with figures only from the brief." : ""}`,
        maxTokens: 1800,
        estimateUsd: 0.04,
      },
      f,
    );
    cost += r.costUsd;
    tokensIn += r.usage.input + r.usage.cacheRead + r.usage.cacheWrite;
    tokensOut += r.usage.output;
    const w = cleanBriefWriteup(claude.parseJson(r.text));
    if (w && numbersGrounded(JSON.stringify(w), data)) writeup = w;
  }
  if (!writeup)
    throw new WriteupError("The write-up did not come out right. No credits were used.");
  const used = await credits.charge(user, "brief", cost, { siteId, tokensIn, tokensOut });
  await saveRead(siteId, "brief", subject, hash, writeup);
  return { writeup, markdown: briefMarkdownFromWriteup(b.keyword, writeup), credits: used };
}

/** A saved brief write-up, without writing one. */
export async function savedBriefWriteup(
  user: User,
  briefId: number,
): Promise<{ writeup: BriefWriteup; markdown: string } | null> {
  const siteId = await activeSiteId(user.id);
  if (!siteId) return null;
  const saved = await savedRead<BriefWriteup>(siteId, "brief", String(briefId));
  if (!saved) return null;
  const { briefsFor } = await import("./brief.server");
  const brief = (await briefsFor(siteId)).find((b) => b.id === briefId);
  return brief?.brief
    ? { writeup: saved.value, markdown: briefMarkdownFromWriteup(brief.brief.keyword, saved.value) }
    : null;
}

// ---------------------------------------------------------------------------
// Why they're cited and you're not.

const WHY_TASK = `Task: an AI assistant answered a question and cited other websites, not the person's site. Explain why the cited pages were chosen, and what the person should change.
Return JSON only: {"reasons": ["what the cited pages do that makes them easy to cite, one sentence each, at most 5"], "changes": ["specific changes for the person's page, or the page to create if none is given, one sentence each, at most 6, most important first"]}.
Ground every reason in the page text and the answer given: the answer's wording, a definition near the top, a list or table, a clear heading for the question, named facts, freshness. Do not claim anything the text does not show. Never recommend buying links or tricking the assistant.`;

export async function whyCited(
  user: User,
  input: { questionId: number; platform: string; myUrl?: string | null },
  f: typeof fetch = fetch,
  fetchPage?: PageFetcher,
): Promise<{ result: WhyCited; credits: number }> {
  const { claude, credits, siteId } = await ready(user, "why_cited");
  const { answerDetail } = await import("./ai-answers.server");
  const detail = await answerDetail(user, input.questionId, input.platform as never);
  if (!detail) throw new WriteupError("This answer has not been checked yet.");
  const q = await first<{ question: string }>(
    "SELECT question FROM ai_questions WHERE id = ? AND site_id = ?",
    [input.questionId, siteId],
  );
  const site = await first<{ url: string }>("SELECT url FROM sites WHERE id = ?", [siteId]);
  const own = hostOf(site?.url ?? "");
  const myUrl = input.myUrl?.trim() || "";
  if (myUrl && hostOf(myUrl) !== own) throw new WriteupError("Choose a page on your own site.");
  const cited = detail.sources.filter((s) => hostOf(s.url) !== own).slice(0, 2);
  if (!cited.length) throw new WriteupError("This answer cited no other websites.");
  const subject = `${input.questionId}:${input.platform}:${detail.week}:${myUrl}`;
  const saved = await savedRead<WhyCited>(siteId, "why_cited", subject);
  if (saved) return { result: saved.value, credits: 0 };
  await credits.assertCredits(user, "why_cited");
  const page = fetchPage ?? (await defaultFetcher());
  const read = async (u: string) => {
    const p = await page(u, { checkOgImage: false }).catch(() => null);
    return p?.ok ? digestText(pageDigest(p.html, u, 1500)) : null;
  };
  const citedText = (await Promise.all(cited.map((s) => read(s.url)))).filter(Boolean);
  if (!citedText.length)
    throw new WriteupError("The cited pages could not be read. Try again later.");
  const mine = myUrl ? await read(myUrl) : null;
  const r = await claude.callClaude(
    {
      model: claude.SONNET,
      task: WHY_TASK,
      prompt: [
        `The question: ${q?.question ?? ""}`,
        `The assistant: ${input.platform}`,
        `Its answer:\n${detail.answer.slice(0, 3500)}`,
        `Pages it cited:\n\n${citedText.join("\n\n")}`,
        mine ? `The person's page:\n${mine}` : "The person has not chosen a page of theirs.",
      ].join("\n\n"),
      maxTokens: 900,
      estimateUsd: 0.035,
    },
    f,
  );
  const result = cleanWhyCited(claude.parseJson(r.text));
  if (!result)
    throw new WriteupError("The explanation did not come out right. No credits were used.");
  const used = await credits.charge(user, "why_cited", r.costUsd, {
    siteId,
    tokensIn: r.usage.input + r.usage.cacheRead + r.usage.cacheWrite,
    tokensOut: r.usage.output,
  });
  await saveRead(siteId, "why_cited", subject, hashOf(subject), result);
  return { result, credits: used };
}

// ---------------------------------------------------------------------------
// Review reply drafts.

const REPLY_TASK = `Task: draft a public reply from the business to one of its negative reviews.
Return the reply text only, no quotes and no heading. At most 90 words.
Rules: thank them and name their specific problem in your own words, so they know it was read. Apologise for their experience without admitting fault or blaming anyone. Do not promise refunds, discounts or fixes, and do not invent facts about what happened. Invite them to continue the conversation privately, with [contact details] as the placeholder. Calm, warm and plain. Never use hyphens or dashes as punctuation. Sign off with the business name.`;

export async function reviewReply(
  user: User,
  reviewId: number,
  f: typeof fetch = fetch,
): Promise<{ reply: string; credits: number }> {
  const { claude, credits, siteId } = await ready(user, "review_reply");
  const review = await first<{ text: string; rating: number | null; source: string }>(
    "SELECT text, rating, source FROM listening_reviews WHERE id = ? AND site_id = ? AND subject = 'you'",
    [reviewId, siteId],
  );
  if (!review) throw new WriteupError("This review was not found.");
  if (!review.text?.trim())
    throw new WriteupError("This review has a rating only, with no text to reply to.");
  const subject = String(reviewId);
  const saved = await savedRead<string>(siteId, "review_reply", subject);
  if (saved) return { reply: saved.value, credits: 0 };
  await credits.assertCredits(user, "review_reply");
  const { listeningState } = await import("./listening.server");
  const brand = (await listeningState(user, siteId)).brand || "the team";
  const r = await claude.callClaude(
    {
      model: claude.SONNET,
      task: REPLY_TASK,
      prompt: `Business name: ${brand}\nRating: ${review.rating ?? "none"} of 5\nThe review:\n${review.text.slice(0, 2000)}`,
      maxTokens: 300,
      estimateUsd: 0.006,
    },
    f,
  );
  const reply = noDash(r.text.replace(/^["']|["']$/g, "")).trim();
  if (reply.split(/\s+/).length < 15)
    throw new WriteupError("The draft did not come out right. No credits were used.");
  const used = await credits.charge(user, "review_reply", r.costUsd, {
    siteId,
    tokensIn: r.usage.input + r.usage.cacheRead + r.usage.cacheWrite,
    tokensOut: r.usage.output,
  });
  await saveRead(siteId, "review_reply", subject, hashOf(subject), reply);
  return { reply, credits: used };
}
