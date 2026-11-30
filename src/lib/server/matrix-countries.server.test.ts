// Integration tests for tracking one site in several countries: plan limits on
// extra countries, keywords counting once per country, and separate positions
// and history per country. Stored search results stand in for the data
// provider, so nothing is fetched. Skipped without a database.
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
const matrix = await import("./matrix.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;
const SA = 2710;
const US = 2840;
const UK = 2826;

async function storeSerp(keyword: string, location: number, ranks: Record<string, number>) {
  const items = Object.entries(ranks).map(([domain, rank]) => ({
    rank,
    domain,
    url: `https://${domain}/page`,
    title: domain,
  }));
  await database.exec(
    "INSERT INTO dfs_serp (keyword, location, device, items, info, fetched_at) VALUES (?, ?, 'mobile', ?, ?, UTC_TIMESTAMP())",
    [
      keyword,
      location,
      JSON.stringify(items),
      JSON.stringify({ organic: items.length, depth: 40, types: [], firstTypes: [] }),
    ],
  );
}

describe("competitor matrix in several countries", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("limits extra countries by plan", async () => {
    const sub = `mc${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "M" });
    await sites.addSite(userId, "starter", `https://mc${unique()}.example.com`);
    assert.equal(matrix.extraCountriesAllowed("starter"), 0);
    assert.equal(matrix.extraCountriesAllowed("pro"), 2);
    assert.equal(matrix.extraCountriesAllowed("agency"), 4);
    await assert.rejects(
      matrix.saveSettings(
        { id: userId, plan: "pro" },
        { location: SA, device: "mobile", competitors: [], extraLocations: [US, UK, 2036] },
      ),
      /up to 2 more countries/,
    );
  });

  it("tracks positions per country and counts keywords per country", async () => {
    const sub = `mc${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "M" });
    const host = `mc${unique()}.example.com`;
    await sites.addSite(userId, "pro", `https://${host}`);
    const user = { id: userId, plan: "pro" as const };
    const keyword = `blue widgets ${unique()}`;
    await storeSerp(keyword, SA, { [host]: 2, "rival.example": 5 });
    await storeSerp(keyword, US, { "rival.example": 1, [host]: 14 });

    await matrix.saveSettings(user, {
      location: SA,
      device: "mobile",
      competitors: ["rival.example"],
      extraLocations: [US],
    });
    const settings = await matrix.settingsFor(
      Number(
        (await database.first<{ id: number }>("SELECT id FROM sites WHERE user_id = ?", [userId]))
          ?.id,
      ),
    );
    assert.deepEqual(settings?.extraLocations, [US]);

    const added = await matrix.addKeywords(user, [keyword]);
    assert.deepEqual(added, { added: 1, queued: 0 });

    const sa = await matrix.matrixState(user, 3);
    assert.equal(sa.viewing, SA);
    assert.equal(sa.rows[0]?.you, 2);
    const us = await matrix.matrixState(user, 3, US);
    assert.equal(us.viewing, US);
    assert.equal(us.rows[0]?.you, 14);
    // A country the site is not tracked in falls back to the main one.
    assert.equal((await matrix.matrixState(user, 3, UK)).viewing, SA);

    const history = await matrix.keywordHistory(user, sa.rows[0]!.keywordId, US);
    assert.equal(history.length, 1);
    assert.equal(history[0]?.you, 14);

    // 26 more keywords in 2 countries is 54 slots, over Pro's 50 per site.
    const many = Array.from({ length: 26 }, (_, i) => `widget ${i} ${unique()}`);
    for (const k of many) {
      await storeSerp(k, SA, {});
      await storeSerp(k, US, {});
    }
    await assert.rejects(matrix.addKeywords(user, many), /Only 24 more keywords fit/);

    // Adding a third country must still fit: 25 keywords in 3 countries is 75.
    await matrix.addKeywords(user, many.slice(0, 24));
    await assert.rejects(
      matrix.saveSettings(user, {
        location: SA,
        device: "mobile",
        competitors: ["rival.example"],
        extraLocations: [US, UK],
      }),
      /25 keywords in 3 countries count as 75/,
    );
  });
});
