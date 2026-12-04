// Integration test for AI answer tracking: questions, posting to the standard
// queue, collecting answers and the known check, and the tab's state.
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
const ai = await import("./ai-answers.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

type Posted = { path: string; body: unknown };

function fakeApi(host: string, posted: Posted[]) {
  let n = 0;
  const ids = new Map<string, string>();
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const path = url.replace(/^https:\/\/api\.dataforseo\.com\/v3/, "");
    const ok = (tasks: unknown[]) =>
      new Response(JSON.stringify({ status_code: 20000, cost: 0.0012, tasks }));
    if (path.endsWith("/task_post")) {
      const body = JSON.parse(String(init?.body)) as Array<Record<string, unknown>>;
      posted.push({ path, body });
      return ok(
        body.map(() => {
          const id = `t${unique()}${(n += 1)}`;
          ids.set(id, path);
          return { id, status_code: 20100, status_message: "Task Created." };
        }),
      );
    }
    if (path.endsWith("/models"))
      return ok([
        {
          result: [
            { model_name: "claude-sonnet-5", task_post_supported: true },
            { model_name: "gpt-5", task_post_supported: true },
            { model_name: "gemini-3-flash", task_post_supported: true },
          ],
        },
      ]);
    if (path.endsWith("/tasks_ready")) {
      const prefix = path.replace(/tasks_ready$/, "task_post");
      return ok([{ result: [...ids].filter(([, p]) => p === prefix).map(([id]) => ({ id })) }]);
    }
    const id = path.split("/").pop()!;
    if (path.includes("llm_responses"))
      return ok([
        {
          id,
          status_code: 20000,
          result: [
            {
              items: [
                {
                  type: "message",
                  sections: [
                    { text: "Ghosttraders is a forex education site. See also BabyPips." },
                  ],
                },
              ],
            },
          ],
        },
      ]);
    if (path.includes("ai_mode"))
      return ok([
        {
          id,
          status_code: 20000,
          result: [
            {
              items: [
                {
                  type: "ai_overview",
                  markdown: "Answer",
                  items: [
                    { references: [{ domain: "babypips.com", url: "https://babypips.com/" }] },
                  ],
                },
              ],
            },
          ],
        },
      ]);
    return ok([
      {
        id,
        status_code: 20000,
        result: [
          {
            markdown: "Ghosttraders explains order blocks well.",
            sources: [
              { url: "https://babypips.com/learn", domain: "babypips.com" },
              { url: `https://${host}/order-blocks/`, domain: host },
            ],
            fan_out_queries: ["order block meaning"],
          },
        ],
      },
    ]);
  }) as typeof fetch;
}

describe("AI answer tracking", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("posts each question once a week, collects answers and the known check", async () => {
    const sub = `aa${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "A" });
    await database.exec("UPDATE users SET plan = 'pro' WHERE id = ?", [userId]);
    const host = `ghosttraders${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    await database.exec(
      "INSERT INTO matrix_settings (site_id, location, device, competitors) VALUES (?, 2710, 'mobile', ?)",
      [siteId, JSON.stringify(["babypips.com"])],
    );
    const user = { id: userId, plan: "pro" as const };

    // Questions are refused below the minimum length and beyond the plan's limit.
    await assert.rejects(ai.addQuestions(user, ["short"]), /8 characters/);
    await ai.addQuestions(user, ["What is an order block?", "What is an order block?"]);
    assert.equal((await ai.questionsFor(siteId)).length, 1);

    const posted: Posted[] = [];
    const f = fakeApi(host, posted);
    // Wait for the straight-away post from addQuestions to settle, then post again: nothing new.
    await new Promise((r) => setTimeout(r, 300));
    await database.exec("DELETE FROM ai_tasks WHERE site_id = ?", [siteId]);
    assert.equal(await ai.postAnswers(siteId, f), 3);
    assert.equal(await ai.postAnswers(siteId, f), 0);
    const chatgpt = posted.find((p) => p.path.includes("chat_gpt/llm_scraper"))!;
    assert.deepEqual(
      (chatgpt.body as Array<Record<string, unknown>>)[0]!["force_web_search"],
      true,
    );
    assert.equal((chatgpt.body as Array<Record<string, unknown>>)[0]!["location_code"], 2710);

    assert.equal(await ai.postKnown(siteId, f), 9);
    const known = posted.find((p) => p.path.includes("claude/llm_responses"))!;
    const kb = (known.body as Array<Record<string, unknown>>)[0]!;
    assert.equal(kb["web_search"], false);
    assert.equal(kb["model_name"], "claude-sonnet-5");

    assert.equal(await ai.collectAi(f), 12);
    assert.equal(await ai.postAnswers(siteId, f), 0, "answered this week");

    const state = await ai.aiAnswersState(user);
    assert.deepEqual(state.headline, { answers: 3, cited: 2, named: 0 });
    const row = state.questions[0]!;
    assert.equal(row.cells.chatgpt?.status, "cited");
    assert.equal(row.cells.chatgpt?.citeRank, 2);
    assert.equal(row.cells.ai_mode?.status, "absent");
    assert.deepEqual(row.instead, ["babypips.com"]);
    const comp = state.shareOfVoice.find((s) => s.domain === "babypips.com");
    assert.equal(comp?.competitor, true);
    assert.equal(comp?.answers, 3);
    assert.deepEqual(
      state.fanout.map((x) => x.query),
      ["order block meaning"],
    );
    assert.equal(state.knownRows.length, 9);
    assert.equal(
      state.knownRows.every((k) => k.competitors.includes("babypips.com")),
      true,
    );
    const detail = await ai.answerDetail(user, row.id, "chatgpt");
    assert.equal(detail?.sources.length, 2);
  });

  it("gives Free nothing and asks for no paid data", async () => {
    const sub = `af${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "F" });
    const state = await ai.aiAnswersState({ id: userId, plan: "free" });
    assert.equal(state.available, false);
    await assert.rejects(
      ai.addQuestions({ id: userId, plan: "free" }, ["What is an order block?"]),
      /Starter/,
    );
  });
});
