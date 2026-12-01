// Integration tests for automatic cost per click in the Visibility Gap
// (paid plans): choosing a country queues the top keywords to fix, the daily volume
// request picks them up, and stored prices come back with the report.
// Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const reports = await import("./reports.server");
const cpc = await import("./gap-cpc.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("priceable keywords", () => {
  it("leaves out searches Google Ads would refuse", () => {
    assert.equal(cpc.priceable("seo audit tool"), true);
    assert.equal(cpc.priceable("what's the best forex broker"), true);
    assert.equal(cpc.priceable("seo @ home"), false);
    assert.equal(cpc.priceable("one two three four five six seven eight nine ten eleven"), false);
    assert.equal(cpc.priceable("x".repeat(81)), false);
  });
});

describe("automatic cost per click", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("queues the top keywords to fix and serves stored prices on paid plans only", async () => {
    const sub = `cpc${unique()}`;
    const userId = await accounts.upsertGoogleUser({
      sub,
      email: `${sub}@example.com`,
      name: "Cpc Test",
    });
    const host = `cpc${unique()}.example.com`;
    const word = `w${unique()}`;
    await reports.saveGapReport(userId, "agency", {
      siteUrl: host,
      settings: { brandTerms: "", cpc: 0, months: 1 },
      rows: [
        { query: `${word} audit tool`, clicks: 20, impressions: 1000, ctr: 0.02, position: 2.4 },
        { query: `${word} agency`, clicks: 25, impressions: 1000, ctr: 0.025, position: 4.2 },
        { query: `${word} @ home`, clicks: 1, impressions: 1000, ctr: 0.001, position: 2 },
        { query: `${word} on track`, clicks: 300, impressions: 1000, ctr: 0.3, position: 1.1 },
      ],
    });
    const report = (await reports.latestGapReport(userId))!;

    // Not on Free.
    await assert.rejects(cpc.setCpcLocation("free", report.site.id, 2710, report), cpc.CpcError);
    await assert.rejects(cpc.setCpcLocation("agency", report.site.id, 1, report), cpc.CpcError);

    await cpc.setCpcLocation("agency", report.site.id, 2710, report);
    const queued = await database.rows<{ keyword: string }>(
      "SELECT keyword FROM cpc_keywords WHERE site_id = ? ORDER BY keyword",
      [report.site.id],
    );
    // Underperforming and priceable only: the symbol and the on track keyword are left out.
    assert.deepEqual(
      queued.map((q) => q.keyword),
      [`${word} agency`, `${word} audit tool`],
    );
    let state = await cpc.cpcState(report, "agency");
    assert.deepEqual(state, { available: true, location: 2710, waiting: 2, estimate: null });

    // The volume task returns: one keyword has a price, the other none.
    await database.exec(
      "INSERT INTO dfs_volume (keyword, location, volume, cpc, fetched_at) VALUES (?, 2710, 900, 3.2, UTC_TIMESTAMP()), (?, 2710, 40, NULL, UTC_TIMESTAMP())",
      [`${word} audit tool`, `${word} agency`],
    );
    state = await cpc.cpcState(report, "agency");
    assert.equal(state.waiting, 0);
    assert.deepEqual(await cpc.cpcMap(report, "agency"), { [`${word} audit tool`]: 3.2 });
    assert.equal(await cpc.cpcMap(report, "free"), undefined);

    // Three months earlier the same keyword cost less: the earlier price is shown.
    await database.exec(
      "INSERT INTO dfs_volume_history (keyword, location, volume, cpc, fetched_on) VALUES (?, 2710, 800, 2.5, UTC_DATE() - INTERVAL 90 DAY)",
      [`${word} audit tool`],
    );
    assert.deepEqual(Object.keys((await cpc.cpcBefore(report, "agency"))!), [`${word} audit tool`]);
    assert.equal((await cpc.cpcBefore(report, "agency"))![`${word} audit tool`]!.cpc, 2.5);

    // History prices each report the same way.
    const history = await reports.gapHistory(userId, "agency");
    assert.equal(history[0]!.adValuePerMonth, 416); // 130 missed clicks × $3.20
  });
});

describe("top 10 only", () => {
  it("prices the 10 keywords with the most missed clicks", () => {
    const rows = Array.from({ length: 15 }, (_, i) => ({
      query: `keyword ${i}`,
      clicks: 0,
      impressions: 200 + i * 100,
      ctr: 0,
      position: 2,
    }));
    const top = cpc.topKeywords({
      id: 1,
      site: { id: 1, url: "example.com" },
      source: "csv",
      settings: { brandTerms: [], cpc: 0, months: 1 },
      rows,
      createdAt: new Date().toISOString(),
    } as never);
    assert.equal(top.length, 10);
    assert.equal(top[0], "keyword 14");
    assert.ok(!top.includes("keyword 4"));
  });
});
