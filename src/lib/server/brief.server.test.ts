// Integration test for content briefs: a stored search result builds the brief
// straight away (ranking pages read through a fake fetch), a missing one waits
// for the queue, and the monthly allowance is counted. Skipped without a database.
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
const briefs = await import("./brief.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("content briefs", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("builds from a stored search, queues a missing one, counts the allowance", async () => {
    const sub = `br${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "B" });
    const host = `br${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "starter", `https://${host}`);
    await database.exec("UPDATE sites SET cpc_location = 2710 WHERE id = ?", [siteId]);
    const keyword = `order block ${unique()}`;
    const items = [
      { rank: 1, domain: "rival.com", url: "https://rival.com/ob", title: "Rival" },
      { rank: 4, domain: host, url: `https://${host}/ob`, title: "Mine" },
    ];
    await database.exec(
      "INSERT INTO dfs_serp (keyword, location, device, items, info, features, fetched_at) VALUES (?, 2710, 'mobile', ?, ?, ?, UTC_TIMESTAMP())",
      [
        keyword,
        JSON.stringify(items),
        JSON.stringify({ depth: 40 }),
        JSON.stringify({
          aiOverview: false,
          aiCited: [],
          snippet: null,
          peopleAlsoAsk: true,
          ads: false,
          video: false,
          localPack: false,
          questions: ["What is it?"],
        }),
      ],
    );
    const fetchPage = (async (url: string) => ({
      ok: true as const,
      url,
      redirects: [],
      html: `<title>Rival guide</title><main><h2>What is an order block</h2><p>${"w ".repeat(900)}</p></main>`,
    })) as never;
    assert.equal(briefs.briefsPerMonth("free"), 0);
    await assert.rejects(briefs.requestBrief({ id: userId, plan: "free" }, siteId, keyword));
    const ready = await briefs.requestBrief(
      { id: userId, plan: "starter" },
      siteId,
      keyword,
      fetch,
      fetchPage,
    );
    assert.equal(ready.status, "ready");
    assert.equal(ready.brief?.yourPage?.position, 4);
    assert.equal(ready.brief?.pages.length, 1);
    assert.equal(ready.brief?.pages[0]?.domain, "rival.com");
    assert.deepEqual(ready.brief?.questions, ["What is it?"]);

    // No stored search: the check is queued and the brief waits.
    const posted: unknown[] = [];
    const f = (async (_u: string, init?: RequestInit) => {
      posted.push(JSON.parse(String(init?.body))[0]);
      return Response.json({
        status_code: 20000,
        cost: 0.003,
        tasks: [{ id: `t${unique()}`, status_code: 20100, data: { tag: "x" } }],
      });
    }) as typeof fetch;
    const waiting = await briefs.requestBrief(
      { id: userId, plan: "starter" },
      siteId,
      `new ${keyword}`,
      f,
      fetchPage,
    );
    assert.equal(waiting.status, "waiting");
    assert.equal((posted[0] as { load_async_ai_overview: boolean }).load_async_ai_overview, true);
    const { usageFor } = await import("./usage.server");
    assert.equal(await usageFor(userId, "brief"), 2);
    assert.equal((await briefs.briefsFor(siteId)).length, 2);
  });
});
