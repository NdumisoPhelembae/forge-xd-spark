// Integration test for social listening: Monday's mentions, Wednesday's
// questions logged as gaps, the monthly tone and reviews through the standard
// queue, logging a competitor's low review, and the plan gate.
// Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");
process.env["DATAFORSEO_LOGIN"] ??= "test";
process.env["DATAFORSEO_PASSWORD"] ??= "test";

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const ls = await import("./listening.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;
const today = new Date().toISOString().slice(0, 10);

function fakeApi(host: string, posted: string[]) {
  let n = 0;
  const tasks = new Map<string, string>();
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const path = String(input).replace(/^https:\/\/api\.dataforseo\.com\/v3/, "");
    const ok = (t: unknown[]) =>
      new Response(JSON.stringify({ status_code: 20000, cost: 0.02, tasks: t }));
    const body = init?.body
      ? (JSON.parse(String(init.body)) as Array<Record<string, unknown>>)[0]!
      : {};
    if (path === "/content_analysis/search/live") {
      const forum = Array.isArray(body["page_type"]);
      const items = forum
        ? [
            {
              url: `https://forum.example.com/q${unique()}`,
              domain: "forum.example.com",
              page_types: ["message-boards"],
              content_info: { title: "How do order blocks work in forex?", date_published: today },
            },
            {
              url: `https://forum.example.com/s${unique()}`,
              domain: "forum.example.com",
              page_types: ["message-boards"],
              content_info: { title: "My week in charts", date_published: today },
            },
          ]
        : [
            {
              url: `https://news.example.com/${body["keyword"]}${unique()}`,
              domain: "news.example.com",
              page_types: ["news"],
              content_info: {
                title: `${body["keyword"]} in the news`,
                connotation_types: { negative: 0.8 },
                date_published: today,
              },
            },
            {
              url: `https://${host}/about/`,
              domain: host,
              content_info: { title: "Own page", date_published: today },
            },
          ];
      return ok([{ id: "x", status_code: 20000, result: [{ items }] }]);
    }
    if (path === "/content_analysis/sentiment_analysis/live")
      return ok([
        {
          id: "x",
          status_code: 20000,
          result: [
            {
              positive_connotation_distribution: {
                positive: { total_count: 7 },
                negative: { total_count: 2 },
                neutral: { total_count: 1 },
              },
              sentiment_connotation_distribution: { happiness: { total_count: 4 } },
            },
          ],
        },
      ]);
    if (path.endsWith("/task_post")) {
      posted.push(path);
      const id = `r${unique()}${(n += 1)}`;
      tasks.set(id, path.replace(/\/task_post$/, ""));
      return ok([{ id, status_code: 20100 }]);
    }
    if (path.endsWith("/tasks_ready")) {
      const base = path.replace(/\/tasks_ready$/, "");
      return ok([{ result: [...tasks].filter(([, p]) => p === base).map(([id]) => ({ id })) }]);
    }
    const id = path.split("/").pop()!;
    return ok([
      {
        id,
        status_code: 20000,
        result: [
          {
            title: "Matched business",
            rating: { value: 3.9 },
            reviews_count: 42,
            items: [
              {
                review_id: `${id}-1`,
                rating: { value: 1 },
                review_text: "Nobody answered my emails after I paid.",
                timestamp: today,
              },
              { review_id: `${id}-2`, rating: { value: 5 }, review_text: "Great" },
            ],
          },
        ],
      },
    ]);
  }) as typeof fetch;
}

describe("social listening", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("runs the weekly and monthly checks and logs what it finds", async () => {
    const sub = `sl${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "S" });
    await database.exec("UPDATE users SET plan = 'pro' WHERE id = ?", [userId]);
    const host = `ghost${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    await database.exec(
      "INSERT INTO matrix_settings (site_id, location, device, competitors) VALUES (?, 2710, 'mobile', ?)",
      [siteId, JSON.stringify(["babypips.com"])],
    );
    const user = { id: userId, plan: "pro" as const };
    await assert.rejects(
      ls.saveSettings(user, {
        topics: ["a", "b", "c", "d", "e", "f"].map((x) => `${x}${x}${x} topic`),
      }),
      /up to 5/,
    );
    await assert.rejects(
      ls.saveSettings(user, { topics: [], profiles: { you: { trustpilot: "not a domain" } } }),
      /Trustpilot for you/,
    );
    await ls.saveSettings(user, {
      topics: ["order blocks"],
      profiles: {
        you: { trustpilot: "https://www.trustpilot.com/review/ghost.example" },
        "babypips.com": { google: "BabyPips Forex", google_play: "com.babypips.app" },
        "not-a-competitor.com": { google: "Ignored" },
      },
    });
    // Let the background first run (with real fetch, which fails offline) settle, then reset it.
    await new Promise((r) => setTimeout(r, 300));
    await database.exec("DELETE FROM listening_runs WHERE site_id = ?", [siteId]);

    const posted: string[] = [];
    const f = fakeApi(host, posted);
    assert.equal(
      await ls.runMentions(siteId, f),
      2,
      "one new mention each for you and the competitor, own pages left out",
    );
    assert.equal(await ls.runMentions(siteId, f), 0, "once a week");
    assert.equal(await ls.runQuestions(siteId, f), 1, "only the question is logged");
    assert.equal(await ls.runTone(siteId, f), 2);
    assert.equal(await ls.postReviews(siteId, f), 3);
    assert.deepEqual(posted.sort(), [
      "/app_data/google/app_reviews/task_post",
      "/business_data/google/reviews/task_post",
      "/business_data/trustpilot/reviews/task_post",
    ]);
    assert.equal(await ls.collectReviews(f), 3);

    const log = await database.rows<{
      type: string;
      topic: string;
      pain: number | null;
      volume: number | null;
    }>("SELECT type, topic, pain, volume FROM listening_log WHERE site_id = ? ORDER BY id", [
      siteId,
    ]);
    assert.deepEqual(
      log.map((l) => l.type),
      ["Brand", "Competitor", "Gap"],
    );
    const gap = log[2]!;
    assert.equal(gap.topic, "How do order blocks work in forex?");
    assert.ok(gap.pain && gap.volume, "scores suggested");

    const s = await ls.listeningState(user);
    assert.equal(s.mentions.length, 2);
    assert.equal(s.mentions[0]!.kind, "brand");
    assert.equal(s.mentions[0]!.tone, "negative");
    assert.equal(s.questions.length, 1, "forum titles that are not questions are not kept");
    assert.equal(s.tone.length, 2);
    assert.equal(s.totals.length, 3);
    assert.equal(s.unanswered.length, 1, "your unanswered 1 star review");
    assert.equal(s.painPoints.length, 2, "the competitor's 1 star reviews on two sources");

    const logId = await ls.logReview(user, s.painPoints[0]!.id);
    assert.equal(await ls.logReview(user, s.painPoints[0]!.id), logId, "logged once");
    const entry = await database.first<{ type: string; platform: string }>(
      "SELECT type, platform FROM listening_log WHERE id = ?",
      [logId],
    );
    assert.equal(entry?.type, "Gap");
    assert.match(entry?.platform ?? "", /reviews$/);
  });

  it("is not available below Pro", async () => {
    const sub = `ss${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "T" });
    const s = await ls.listeningState({ id: userId, plan: "starter" });
    assert.equal(s.available, false);
    await assert.rejects(ls.saveSettings({ id: userId, plan: "starter" }, { topics: [] }), /Pro/);
  });
});
