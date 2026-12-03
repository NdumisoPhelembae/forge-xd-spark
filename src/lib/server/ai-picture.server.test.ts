// Integration test for the AI search picture: AI Overview citations per page
// from stored search checks, joined with GEO scores. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const picture = await import("./ai-picture.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("AI search picture", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("puts pages with an uncited AI Overview first and nudges a GEO check", async () => {
    const sub = `ap${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "A" });
    const host = `ap${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    const k1 = `what is a pip ${unique()}`;
    const k2 = `best broker ${unique()}`;
    await database.exec(
      "INSERT INTO gsc_trends (site_id, data, fetched_at) VALUES (?, ?, UTC_TIMESTAMP())",
      [
        siteId,
        JSON.stringify({
          landing: { [k1]: `https://${host}/pips/`, [k2]: `https://${host}/brokers` },
        }),
      ],
    );
    await database.exec(
      "INSERT INTO matrix_settings (site_id, location, device, competitors) VALUES (?, 2710, 'desktop', '[]')",
      [siteId],
    );
    const features = (overview: boolean, cited: string[]) =>
      JSON.stringify({
        aiOverview: overview,
        aiCited: cited,
        snippet: null,
        peopleAlsoAsk: false,
        ads: false,
        video: false,
        localPack: false,
      });
    await database.exec(
      `INSERT INTO dfs_serp (keyword, location, device, items, fetched_at, features)
       VALUES (?, 2710, 'desktop', '[]', UTC_TIMESTAMP(), ?), (?, 2710, 'desktop', '[]', UTC_TIMESTAMP(), ?)`,
      [k1, features(true, ["other.com"]), k2, features(true, [host])],
    );
    await database.exec("INSERT INTO geo_checks (user_id, url, result) VALUES (?, ?, ?)", [
      userId,
      `https://${host}/brokers`,
      JSON.stringify({ score: 82 }),
    ]);

    const p = await picture.aiPicture({ id: userId, plan: "pro" });
    assert.ok(p);
    assert.equal(p.searchesChecked, 2);
    assert.equal(p.withOverview, 2);
    assert.equal(p.cited, 1);
    assert.equal(p.rows[0]?.path, "/pips");
    assert.match(p.rows[0]?.nudge ?? "", /Run a GEO check/);
    const brokers = p.rows.find((r) => r.path === "/brokers");
    assert.equal(brokers?.geo?.score, 82);
    assert.equal(brokers?.nudge, null);
    assert.match(
      picture.nudgeFor({
        url: "/",
        path: "/",
        searches: [],
        geo: { score: 56, checkedOn: "2026-11-29" },
        aiVisits: 4,
        aiFrom: [],
      }) ?? "",
      /GEO score 56/,
    );
  });
});
