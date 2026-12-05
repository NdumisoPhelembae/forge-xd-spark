// Integration test for the intelligence layer: "What this means" is written
// from the tab's data, saved, rewritten only when the data changes, and drops
// figures that are not in the data; "Ask about this" charges credits. The AI
// is faked. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");
process.env["ANTHROPIC_API_KEY"] ??= "test-key";

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const insight = await import("./insight.server");
const credits = await import("./ai-credits.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("grounded figures", () => {
  it("allows small counting numbers and years, and refuses figures not in the data", () => {
    const data = '{"sitesLinking":120,"lost":4,"share":"14.5"}';
    assert.equal(insight.numbersGrounded("120 sites link to you, 4 were lost in 2026", data), true);
    assert.equal(insight.numbersGrounded("Your share is 14.5%", data), true);
    assert.equal(insight.numbersGrounded("You gained 340 links", data), false);
    assert.deepEqual(insight.numbersIn("1,200 clicks and 3.5%"), ["1200", "3.5"]);
    // A figure inside a longer number in the data does not count as found.
    assert.equal(
      insight.numbersGrounded("You gained 340 links", '{"site":"x1765340912.example"}'),
      false,
    );
  });
});

describe("intelligence layer", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("writes, saves and only rewrites the explanation when the data changes", async () => {
    const sub = `in${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "I" });
    await database.exec("UPDATE users SET plan = 'pro' WHERE id = ?", [userId]);
    const siteId = await sites.addSite(userId, "pro", `https://in${unique()}.example.com`);
    await database.exec(
      "INSERT INTO backlink_data (site_id, kind, data, fetched_at) VALUES (?, 'summary', ?, UTC_TIMESTAMP())",
      [
        siteId,
        JSON.stringify({
          backlinks: 900,
          referringDomains: 120,
          referringDomainsNofollow: 30,
          rank: 200,
          spamScore: 1,
          brokenBacklinks: 0,
          brokenPages: 0,
        }),
      ],
    );
    const user = { id: userId, plan: "pro" as const };
    let calls = 0;
    let reply = JSON.stringify({
      headline: "120 sites link to you.",
      points: [
        { title: "Strong base", detail: "120 linking sites is a solid start." },
        { title: "Invented", detail: "You gained 340 links last week." },
      ],
      next: "Check the broken pages list first.",
    });
    const f = (async () => {
      calls += 1;
      return Response.json({
        content: [{ type: "text", text: reply }],
        usage: { input_tokens: 3000, output_tokens: 300 },
      });
    }) as unknown as typeof fetch;

    const one = await insight.insightFor(user, "backlinks", f);
    assert.equal(one.insight?.headline, "120 sites link to you.");
    assert.deepEqual(
      one.insight?.points.map((p) => p.title),
      ["Strong base"],
      "the point with a figure not in the data is dropped",
    );
    assert.equal(calls, 1);
    await insight.insightFor(user, "backlinks", f);
    assert.equal(calls, 1, "saved, not written again");

    // New data, but written less than a day ago: the saved one stays.
    await database.exec(
      "UPDATE backlink_data SET data = ? WHERE site_id = ? AND kind = 'summary'",
      [
        JSON.stringify({
          backlinks: 950,
          referringDomains: 125,
          referringDomainsNofollow: 30,
          rank: 200,
          spamScore: 1,
          brokenBacklinks: 0,
          brokenPages: 0,
        }),
        siteId,
      ],
    );
    await insight.insightFor(user, "backlinks", f);
    assert.equal(calls, 1);
    // A day later it is rewritten from the new data.
    await database.exec(
      "UPDATE ai_insights SET written_at = UTC_TIMESTAMP() - INTERVAL 2 DAY WHERE site_id = ?",
      [siteId],
    );
    reply = JSON.stringify({ headline: "125 sites link to you now.", points: [], next: "" });
    const two = await insight.insightFor(user, "backlinks", f);
    assert.equal(two.insight?.headline, "125 sites link to you now.");
    assert.equal(calls, 2);

    // A headline with an invented figure is not shown; the saved one stays.
    await database.exec(
      "UPDATE ai_insights SET written_at = UTC_TIMESTAMP() - INTERVAL 2 DAY, data_hash = 'x' WHERE site_id = ?",
      [siteId],
    );
    reply = JSON.stringify({ headline: "You have 9999 links.", points: [], next: "" });
    const three = await insight.insightFor(user, "backlinks", f);
    assert.equal(three.insight?.headline, "125 sites link to you now.");

    // Asking charges the credits used: 3,000 in and 300 out on Sonnet is $0.009, 5 credits.
    reply = "Fix the broken pages first, because 125 sites already link to you.";
    const before = (await credits.balanceFor(user)).total;
    const r = await insight.askTab(user, "backlinks", "What should I do first?", [], f);
    assert.match(r.answer, /broken pages/);
    assert.equal(r.credits, 5);
    assert.equal((await credits.balanceFor(user)).total, before - 5);
    await assert.rejects(insight.askTab(user, "billing", "x?", [], f), /not available/);
  });

  it("gives Free nothing", async () => {
    const sub = `if${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "F" });
    const r = await insight.insightFor({ id: userId, plan: "free" }, "gap");
    assert.equal(r.insight, null);
    await assert.rejects(
      insight.askTab({ id: userId, plan: "free" }, "gap", "why?", []),
      /paid plans/,
    );
  });
});
