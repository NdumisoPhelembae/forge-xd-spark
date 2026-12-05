// Integration test for the AI layer: the cannibalisation Watch read (built in,
// saved, never redone while the pages stay the same), report summaries that
// drop figures not in the report, and the credit write-ups (review reply,
// brief write-up): charged once, saved, free to open again, nothing charged
// when the AI fails. The AI and the pages are faked. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");
process.env["ANTHROPIC_API_KEY"] ??= "test-key";

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const layer = await import("./ai-layer.server");
const writeups = await import("./ai-writeups.server");
const credits = await import("./ai-credits.server");
const insight = await import("./insight.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

/** A fake AI that returns the queued replies in order and counts the calls. */
function fakeAi(replies: string[]) {
  const state = { calls: 0, prompts: [] as string[] };
  const f = (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      messages: Array<{ content: string }>;
    };
    state.prompts.push(body.messages.at(-1)?.content ?? "");
    const text = replies[Math.min(state.calls, replies.length - 1)]!;
    state.calls += 1;
    return Response.json({
      content: [{ type: "text", text }],
      usage: { input_tokens: 2000, output_tokens: 400 },
    });
  }) as unknown as typeof fetch;
  return { f, state };
}

describe("report summary facts", () => {
  const report = {
    available: true,
    span: 1 as const,
    from: "2026-10",
    siteUrl: "https://gt.example",
    months: ["2026-10"],
    month: "2026-10",
    now: { clicks: 1200, impressions: 40000, ctr: 0.03, position: 8.4, days: 31 },
    previous: { clicks: 1000, impressions: 38000, ctr: 0.0263, position: 9.1, days: 31 },
    lastYear: null,
    did: [{ on: "2026-10-04", kind: "ctr" as never, title: "CTR test on lot size", detail: "" }],
    gained: [{ page: "https://gt.example/lot", before: 100, after: 180 }],
    lost: [],
    updates: [],
    next: [{ title: "Fix 3 broken pages", detail: "", valueLabel: "High" }],
  };
  it("writes the report's figures the way the report shows them, with the change worked out", () => {
    const facts = layer.reportFacts(report)!;
    assert.match(facts, /Clicks from Google: 1,200, up 20% on the period before \(1,000\)/);
    assert.match(facts, /Click through rate: 3\.0%/);
    assert.match(facts, /CTR test on lot size/);
  });
  it("keeps a summary only when its figures are in the facts", () => {
    const facts = layer.reportFacts(report)!;
    const good = layer.cleanSummary(
      {
        headline: "Clicks rose 20% to 1,200.",
        points: ["The lot size page grew to 180.", "It gained 500 links."],
      },
      facts,
      insight.numbersGrounded,
    );
    assert.deepEqual(good, {
      headline: "Clicks rose 20% to 1,200.",
      points: ["The lot size page grew to 180."],
    });
    assert.equal(
      layer.cleanSummary(
        { headline: "Clicks rose 35%.", points: [] },
        facts,
        insight.numbersGrounded,
      ),
      null,
    );
  });
});

describe("AI layer", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  async function proSite() {
    const sub = `aw${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "W" });
    await database.exec("UPDATE users SET plan = 'pro' WHERE id = ?", [userId]);
    const host = `aw${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    return { user: { id: userId, plan: "pro" as const }, siteId, host };
  }

  it("reads both pages for a search on Watch, saves it, and does not read again", async () => {
    const { user, siteId, host } = await proSite();
    const a = `https://${host}/what-is-a-pip`;
    const b = `https://${host}/pip-calculator`;
    const group = {
      query: "pip value",
      impressions: 900,
      clicks: 20,
      splitImpressions: 300,
      severity: "high",
      swaps: null,
      pages: [
        {
          page: a,
          clicks: 15,
          impressions: 600,
          position: 6,
          share: 0.66,
          main: true,
          mainQuery: "what is a pip",
        },
        {
          page: b,
          clicks: 5,
          impressions: 300,
          position: 9,
          share: 0.33,
          main: false,
          mainQuery: "pip calculator",
        },
      ],
    };
    await database.exec(
      "INSERT INTO reports (user_id, site_id, kind, source, settings, data) VALUES (?, ?, 'cannibalisation', 'search_console', ?, ?)",
      [user.id, siteId, JSON.stringify({ minImpressions: 100, total: 1 }), JSON.stringify([group])],
    );
    const pages: string[] = [];
    const fetchPage = async (url: string) => {
      pages.push(url);
      return {
        ok: true as const,
        url,
        html: `<title>${url}</title><main><h1>${url.includes("calculator") ? "Pip calculator" : "What is a pip"}</h1><p>This page explains everything about pips for new forex traders today.</p></main>`,
      };
    };
    const { f, state } = fakeAi([
      JSON.stringify({
        pages: [
          { url: a, intent: "Teaches what a pip is." },
          { url: b, intent: "Works out pip value for a trade." },
        ],
        same: "different",
        why: "One teaches the idea, the other does the sum.",
        action: "Link the guide to the calculator.",
      }),
    ]);
    const one = await layer.watchReads(user, ["Pip value", "not a search"], f, fetchPage);
    assert.equal(one.available, true);
    assert.equal(one.reads["pip value"]?.same, "different");
    assert.equal(one.reads["not a search"], null);
    assert.equal(state.calls, 1);
    assert.match(state.prompts[0]!, /Pip calculator/);
    assert.deepEqual(pages.sort(), [b, a].sort());
    // Opened again: the saved read, no new call and no page fetch.
    const two = await layer.watchReads(user, ["pip value"], f, fetchPage);
    assert.equal(two.reads["pip value"]?.action, "Link the guide to the calculator.");
    assert.equal(state.calls, 1);
    assert.equal(pages.length, 2);
    // Built in: no credits used.
    assert.equal((await credits.balanceFor(user)).monthlyLeft, 400);
  });

  it("drafts a review reply once, charges for it once, and refuses other sites' reviews", async () => {
    const { user, siteId } = await proSite();
    const r = await database.exec(
      `INSERT INTO listening_reviews (site_id, subject, source, review_id, rating, text, fetched_at)
        VALUES (?, 'you', 'google', ?, 1, 'Waited two weeks for my course login and nobody answered my emails.', UTC_TIMESTAMP())`,
      [siteId, `r${unique()}`],
    );
    const reviewId = Number(r.insertId);
    const { f, state } = fakeAi([
      "Thank you for telling us about the two week wait for your course login — that is not the experience we want for you. We are sorry. Please reach us at [contact details] so we can look into it with you. The GhostTraders team",
    ]);
    const one = await writeups.reviewReply(user, reviewId, f);
    assert.doesNotMatch(one.reply, /—/);
    assert.ok(one.credits > 0);
    const left = (await credits.balanceFor(user)).monthlyLeft;
    assert.equal(left, 400 - one.credits);
    const two = await writeups.reviewReply(user, reviewId, f);
    assert.equal(two.credits, 0);
    assert.equal(two.reply, one.reply);
    assert.equal(state.calls, 1);
    const other = await proSite();
    await assert.rejects(writeups.reviewReply(other.user, reviewId, f), /not found/);
  });

  it("writes a brief write-up from the brief's figures only, and charges nothing when it fails", async () => {
    const { user, siteId } = await proSite();
    const brief = {
      keyword: "lot size calculator",
      intent: "Transactional",
      country: "South Africa",
      createdOn: "2026-12-05",
      yourPage: null,
      wordTarget: { min: 900, typical: 1400 },
      mustCover: ["What lot size means", "Risk per trade"],
      fewCover: ["Lot size for indices"],
      unanswered: ["What lot size for R1000?"],
      questions: ["How do I calculate lot size?"],
      aiOverview: { shown: false, cited: [] },
      pages: [
        {
          rank: 1,
          url: "https://x.example",
          domain: "x.example",
          title: "Calc",
          wordCount: 1200,
          headings: ["How it works"],
        },
      ],
      links: [],
      rules: [],
    };
    const r = await database.exec(
      "INSERT INTO content_briefs (user_id, site_id, keyword, location, device, status, data) VALUES (?, ?, ?, 2710, 'mobile', 'ready', ?)",
      [user.id, siteId, brief.keyword, JSON.stringify(brief)],
    );
    const briefId = Number(r.insertId);
    const outline = [
      { heading: "What a lot size calculator does", level: 2, covers: "Define lot size." },
      { heading: "Risk per trade and lot size", level: 2, covers: "Tie risk to size." },
      { heading: "Lot size for indices", level: 3, covers: "Go deeper than the rest." },
    ];
    // Both attempts invent a figure: nothing is saved and no credits are charged.
    const bad = fakeAi([
      JSON.stringify({
        h1: "Lot size calculator",
        intro: "Aim for 2500 words.",
        angle: "a",
        outline,
        faqs: [],
      }),
    ]);
    await assert.rejects(writeups.briefWriteup(user, briefId, bad.f), /No credits were used/);
    assert.equal(bad.state.calls, 2);
    assert.equal((await credits.balanceFor(user)).monthlyLeft, 400);
    // A good one is charged once and saved.
    const good = fakeAi([
      JSON.stringify({
        h1: "Lot size calculator for forex traders",
        intro: "Work out your lot size in seconds. Around 1400 words covers it.",
        angle: "Worked examples for small accounts.",
        outline,
        faqs: ["What lot size for R1000?"],
      }),
    ]);
    const one = await writeups.briefWriteup(user, briefId, good.f);
    assert.ok(one.credits > 0);
    assert.match(one.markdown, /# Lot size calculator for forex traders/);
    const two = await writeups.briefWriteup(user, briefId, good.f);
    assert.equal(two.credits, 0);
    assert.equal(good.state.calls, 1);
    assert.equal((await writeups.savedBriefWriteup(user, briefId))?.writeup.h1, one.writeup.h1);
  });
});
