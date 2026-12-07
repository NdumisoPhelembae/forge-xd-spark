// The default country is the one a site's search impressions come from most, so
// no market is assumed: ForgeXD sells worldwide (Ndumiso, 8 December 2026).
// Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const archive = await import("./gsc-archive.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("main country", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("picks the tracked country with the most impressions, or none", async () => {
    const sub = `mc${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "M" });
    const siteId = await sites.addSite(userId, "pro", `https://mc${unique()}.example.com`);
    assert.equal(await archive.mainCountry(siteId), null, "no data: no assumption");
    for (const [item, impressions] of [
      ["xkx", 9000], // not a tracked country: skipped
      ["usa", 5000],
      ["zaf", 1200],
    ] as const)
      await database.exec(
        `INSERT INTO gsc_daily_split (site_id, day, dim, item, clicks, impressions, position)
         VALUES (?, UTC_DATE() - INTERVAL 3 DAY, 'country', ?, 10, ?, 5)`,
        [siteId, item, impressions],
      );
    assert.equal(await archive.mainCountry(siteId), 2840);
  });
});
