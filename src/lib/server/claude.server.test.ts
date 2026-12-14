// The Claude call: up-front thinking off for each model, a reply cut off by
// max_tokens retried once with more room and never used as it is, and a
// refusal reported. The API is faked. Skipped without a database (spend is recorded).
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["ANTHROPIC_API_KEY"] ??= "test-key";

const database = await import("./db.server");
const claude = await import("./claude.server");

const reply = (text: string, stop: string) =>
  Response.json({
    content: [{ type: "text", text }],
    stop_reason: stop,
    usage: { input_tokens: 100, output_tokens: 50 },
  });

describe("thinking settings", () => {
  it("turns up-front thinking off the way each model accepts", () => {
    assert.deepEqual(claude.thinkingFor(claude.SONNET), { type: "between_tools" });
    assert.deepEqual(claude.thinkingFor(claude.HAIKU), { type: "disabled" });
  });
});

describe("Claude call", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("retries a cut off reply with twice the room, and fails rather than use half an answer", async () => {
    const sent: Array<{ max_tokens: number; thinking: unknown }> = [];
    let n = 0;
    const f = (async (_u: string | URL | Request, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      n += 1;
      return n === 1
        ? reply("Not confirmed. The tab shows 69 searches but 0 are mar", "max_tokens")
        : reply("Full answer.", "end_turn");
    }) as typeof fetch;
    const r = await claude.callClaude(
      { model: claude.SONNET, task: "t", prompt: "p", maxTokens: 450 },
      f,
    );
    assert.equal(r.text, "Full answer.");
    assert.deepEqual(
      sent.map((s) => s.max_tokens),
      [450, 900],
    );
    assert.deepEqual(sent[0]!.thinking, { type: "between_tools" });
    assert.ok(r.costUsd > 0);

    const always = (async () => reply("cut", "max_tokens")) as unknown as typeof fetch;
    await assert.rejects(
      claude.callClaude({ model: claude.HAIKU, task: "t", prompt: "p", maxTokens: 100 }, always),
      /could not finish/,
    );
    const refused = (async () => reply("", "refusal")) as unknown as typeof fetch;
    await assert.rejects(
      claude.callClaude({ model: claude.HAIKU, task: "t", prompt: "p", maxTokens: 100 }, refused),
      /rephrase/,
    );
  });

  it("counts calls still in flight against the daily cap, so a burst cannot overshoot it", async () => {
    const row = await database.first<{ cost: string | number }>(
      "SELECT cost FROM claude_spend WHERE day = UTC_DATE()",
    );
    const spent = Number(row?.cost ?? 0);
    // Room for one call of the estimate below, not two.
    process.env["CLAUDE_DAILY_LIMIT_USD"] = String(spent + 0.15);
    let calls = 0;
    const slow = (async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 200));
      return reply("ok", "end_turn");
    }) as unknown as typeof fetch;
    try {
      const results = await Promise.allSettled(
        Array.from({ length: 5 }, () =>
          claude.callClaude(
            { model: claude.HAIKU, task: "t", prompt: "p", maxTokens: 100, estimateUsd: 0.1 },
            slow,
          ),
        ),
      );
      assert.equal(calls, 1, "only one call reached the provider");
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    } finally {
      delete process.env["CLAUDE_DAILY_LIMIT_USD"];
    }
  });
});
