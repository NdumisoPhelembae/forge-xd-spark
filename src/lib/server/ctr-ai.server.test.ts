// Test for AI rewrites: options that break a rule are retried once, only
// options that pass every check are offered, and credits are charged for both
// calls. The AI is faked. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");
process.env["ANTHROPIC_API_KEY"] ??= "test-key";

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const ai = await import("./ctr-ai.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

const GOOD_1 = {
  title: "Order Block Trading Explained: 5 Rules to Spot Them in 2026",
  meta: "Learn what an order block is, how banks leave them on the chart and how to trade them with clear entries and stops. Read the full guide with examples now.",
  angle: "How to",
};
const GOOD_2 = {
  title: "Order Block Strategy (2026): How Smart Money Traders Enter",
  meta: "An order block marks where big players bought or sold. See how to find one, confirm it and set your stop so you trade with them. Start the free guide now.",
  angle: "Strategy",
};
const BROKEN = { title: "Order blocks - a guide", meta: "Too short.", angle: "Short" };

describe("AI rewrites", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("retries options that break a rule and offers only those that pass", async () => {
    const sub = `cw${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "W" });
    const user = { id: userId, plan: "starter" as const };
    const replies = [{ options: [GOOD_1, BROKEN] }, { options: [GOOD_2] }];
    const prompts: string[] = [];
    const f = (async (_u: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
      prompts.push(body.messages.at(-1)!.content);
      return Response.json({
        content: [{ type: "text", text: JSON.stringify(replies.shift()) }],
        usage: { input_tokens: 1500, output_tokens: 300 },
      });
    }) as unknown as typeof fetch;
    const r = await ai.writeRewrites(
      user,
      {
        keyword: "order block",
        pageUrl: "https://gt.example/ob/",
        oldTitle: "Order Blocks",
        oldMeta: "Old meta.",
      },
      f,
    );
    assert.deepEqual(
      r.options.map((o) => o.title),
      [GOOD_1.title, GOOD_2.title],
    );
    assert.equal(prompts.length, 2);
    assert.match(prompts[1]!, /broke the rules/);
    assert.match(prompts[1]!, /No hyphens or dashes/);
    // Two calls of 1,500 in and 300 out on Sonnet: $0.012, 6 credits.
    assert.equal(r.credits, 6);
  });

  it("is not on Free", async () => {
    const sub = `cf${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "F" });
    await assert.rejects(
      ai.writeRewrites(
        { id: userId, plan: "free" },
        { keyword: "x", pageUrl: "", oldTitle: "", oldMeta: "" },
      ),
      /paid plans/,
    );
  });
});
