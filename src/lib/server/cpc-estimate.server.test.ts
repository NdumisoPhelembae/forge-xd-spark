// Integration test for the automatic cost per click estimate: when Google Ads
// has no price for a site's top keywords, the typical price of the searches the
// site ranks for that advertisers bid on (brand searches left out) prices the
// rest. Keyword data is mocked. Skipped without a database.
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
const cpc = await import("./gap-cpc.server");
const { ESTIMATE_KEY } = await import("../visibility-gap");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

const item = (keyword: string, volume: number, price: number | null) => ({
  keyword_data: { keyword, keyword_info: { search_volume: volume, cpc: price } },
  ranked_serp_element: { serp_item: { rank_group: 4, url: "https://x/" } },
});

describe("cost per click estimate", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("estimates from priced, non brand searches and prices keywords with none", async () => {
    const sub = `ce${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "E" });
    const host = `gt${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "agency", `https://${host}`);
    const brand = host.split(".")[0]!;
    let body: Record<string, unknown> | null = null;
    const fake = (async (_u: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body))[0];
      const items = [
        item("forex trading south africa", 2000, 0.9),
        item("best forex broker", 900, 2.4),
        item("lot size calculator", 1000, 0.35),
        item(`${brand} course`, 5000, 9),
        item("0.1 lot size in dollars", 4000, null),
      ];
      return new Response(
        JSON.stringify({
          status_code: 20000,
          cost: 0.07,
          tasks: [{ status_code: 20000, result: [{ items }] }],
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    const est = await cpc.estimateCpc(
      { id: siteId, url: `https://${host}`, brandTerms: "", userId, plan: "agency" },
      2710,
      fake,
    );
    assert.equal(body!["location_code"], 2710);
    assert.equal(est.sample, 3);
    assert.equal(est.cpc, 0.9);
    assert.ok(!est.examples.some((e) => e.keyword.includes(brand)));
    const stored = await cpc.cpcEstimate(siteId, 2710);
    assert.equal(stored?.cpc, 0.9);
    assert.equal(await cpc.cpcEstimate(siteId, 2840), null);

    await database.exec("UPDATE sites SET cpc_location = 2710 WHERE id = ?", [siteId]);
    const report = {
      id: 1,
      site: { id: siteId, url: host, brandTerms: "" },
      source: "csv",
      settings: { brandTerms: [], cpc: 0, months: 1 },
      rows: [],
      createdAt: new Date().toISOString(),
    } as never;
    const map = await cpc.cpcMap(report, "agency");
    assert.equal(map?.[ESTIMATE_KEY], 0.9);
  });
});
