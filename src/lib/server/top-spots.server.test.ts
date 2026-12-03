// Integration test for "Top spot held by": position 1 from the latest stored
// search check, your own site marked, tracked keywords listed. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const spots = await import("./top-spots.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("top spots", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("names the site at position 1 and marks your own", async () => {
    const sub = `ts${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "T" });
    const host = `ts${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    await database.exec(
      "INSERT INTO matrix_settings (site_id, location, device, competitors) VALUES (?, 2710, 'mobile', '[]')",
      [siteId],
    );
    const a = `forex course ${unique()}`;
    const b = `trading journal ${unique()}`;
    const items = (first: string) =>
      JSON.stringify([
        { rank: 2, domain: "second.com", url: "https://second.com/", title: "" },
        { rank: 1, domain: first, url: `https://${first}/x`, title: "" },
      ]);
    await database.exec(
      `INSERT INTO dfs_serp (keyword, location, device, items, fetched_at)
       VALUES (?, 2710, 'mobile', ?, UTC_TIMESTAMP()), (?, 2710, 'mobile', ?, UTC_TIMESTAMP())`,
      [a, items("www.rival.co.za"), b, items(`www.${host}`)],
    );
    const r = await spots.topSpots({ id: userId, plan: "pro" }, [a, b, "never checked"]);
    assert.equal(r.spots[a]?.domain, "rival.co.za");
    assert.equal(r.spots[a]?.you, false);
    assert.equal(r.spots[b]?.you, true);
    assert.equal(r.spots["never checked"], undefined);
    assert.equal(r.canTrack, true);
  });
});
