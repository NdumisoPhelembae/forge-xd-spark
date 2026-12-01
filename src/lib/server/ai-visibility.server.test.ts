// Integration test for AI visibility: AI mentions from the LLM Mentions data
// (mocked), the Search Console Generative AI upload, the site scan save, and
// the joined overview. Skipped without a database.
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
const mentions = await import("./ai-mentions.server");
const impressions = await import("./ai-impressions.server");
const scans = await import("./geo-scan.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

function fakeDfs(calls: unknown[]): typeof fetch {
  return (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body))[0];
    calls.push(body);
    const isBrand = Boolean(body.target[0].keyword);
    const result = {
      total: {
        platform: [
          {
            key: body.platform,
            mentions: isBrand ? 7 : body.platform === "chat_gpt" ? 3 : 42,
            ai_search_volume: 900,
          },
        ],
        sources_domain: isBrand ? [{ key: "reviews.example", mentions: 5 }] : [],
      },
    };
    return new Response(
      JSON.stringify({
        status_code: 20000,
        cost: 0.11,
        tasks: [{ status_code: 20000, result: [result] }],
      }),
      { status: 200 },
    );
  }) as typeof fetch;
}

describe("AI visibility", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("checks AI mentions on Pro, stores them and limits manual checks", async () => {
    const sub = `am${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "M" });
    const host = `am${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    assert.equal(mentions.mentionsAvailable("starter"), false);
    assert.equal(mentions.mentionsAvailable("pro"), true);
    assert.equal(await mentions.canCheckNow(siteId), true);
    const calls: Array<Record<string, unknown>> = [];
    const data = await mentions.checkMentions({ id: userId, plan: "pro" }, siteId, fakeDfs(calls));
    assert.equal(calls.length, 3);
    assert.equal(data.googleSite?.mentions, 42);
    assert.equal(data.chatgptSite?.mentions, 3);
    assert.equal(data.googleBrand?.mentions, 7);
    assert.equal(data.googleBrand?.sources[0]?.domain, "reviews.example");
    assert.equal(data.brand, host.split(".")[0]);
    assert.equal(calls[1]!["location_code"], 2840);
    const stored = await mentions.latestMentions(siteId);
    assert.equal(stored?.current.googleSite?.mentions, 42);
    assert.equal(await mentions.canCheckNow(siteId), false);
  });

  it("stores Search Console AI impressions with the previous upload", async () => {
    const sub = `ai${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "I" });
    const siteId = await sites.addSite(userId, "starter", `https://ai${unique()}.example.com`);
    await assert.rejects(impressions.saveImpressions(siteId, { pages: [] }));
    await impressions.saveImpressions(siteId, {
      pages: [{ url: "https://x.com/a", impressions: 5 }],
    });
    await impressions.saveImpressions(siteId, {
      pages: [{ url: "https://x.com/a", impressions: 9 }],
      days: [{ date: "2026-11-01", impressions: 9 }],
    });
    const latest = await impressions.latestImpressions(siteId);
    assert.equal(latest?.current.total, 9);
    assert.equal(latest?.previous?.total, 5);
  });

  it("saves a site scan once, with the access checks", async () => {
    const sub = `gs${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "S" });
    const siteId = await sites.addSite(userId, "pro", `https://gs${unique()}.invalid`);
    const inserted = await database.exec("INSERT INTO geo_scans (user_id, site_id) VALUES (?, ?)", [
      userId,
      siteId,
    ]);
    const id = Number(inserted.insertId);
    const pages = [
      {
        url: "https://x.invalid/",
        kind: "home",
        title: "Home",
        score: 70,
        rating: "developing",
        readable: "strong",
        weakest: [],
      },
      {
        url: "https://x.invalid/a",
        kind: "article",
        title: "A",
        score: 30,
        rating: "weak",
        readable: "weak",
        weakest: [{ label: "Answer first", rating: "weak", fix: "Lead." }],
      },
    ];
    await assert.rejects(scans.saveScan({ id: userId + 999999 }, id, pages));
    const saved = await scans.saveScan({ id: userId }, id, pages);
    assert.equal(saved.scan.score, 50);
    assert.equal(saved.scan.gates.javascript.rating, "weak");
    await assert.rejects(scans.saveScan({ id: userId }, id, pages));
    assert.equal((await scans.latestScan(siteId))?.scan.pages.length, 2);
  });
});
