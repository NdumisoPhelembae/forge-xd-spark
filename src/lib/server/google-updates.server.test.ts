// Integration test for Google update tracking: reading Google's feed, and a
// site's before and after for one update against a fake Search Console.
// Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const updates = await import("./google-updates.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

describe("Google updates", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("drops an update that was only announced, and measures again when its start is corrected", async () => {
    const id = `p${unique()}`;
    const entry = (notes: Array<{ when: string; text: string }>) =>
      (async () =>
        Response.json([
          {
            id,
            external_desc: "Test 2026 core update",
            begin: `${daysAgo(30)}T10:00:00+00:00`,
            service_name: "Ranking",
            updates: notes,
          },
        ])) as unknown as typeof fetch;
    const sub = `gu${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "P" });
    const siteId = await sites.addSite(userId, "starter", `https://gu${unique()}.example.com`);
    const measured = () =>
      database.exec(
        "INSERT INTO update_impacts (site_id, update_id, data, computed_at) VALUES (?, ?, '{}', UTC_TIMESTAMP())",
        [siteId, id],
      );
    const saved = async () => (await updates.recentUpdates()).find((u) => u.id === id)?.begin;
    await updates.refreshFeed(entry([]), true);
    await measured();
    assert.equal(await saved(), daysAgo(30));

    const announced = { when: `${daysAgo(30)}T10:00:00+00:00`, text: "Preannounced the update." };
    await updates.refreshFeed(entry([announced]), true);
    assert.equal(await saved(), undefined);
    assert.equal((await updates.impactsFor(siteId))[id], undefined);

    const released = (n: number) => ({
      when: `${daysAgo(n)}T10:00:00+00:00`,
      text: "Released it.",
    });
    await updates.refreshFeed(entry([released(20), announced]), true);
    await measured();
    await updates.refreshFeed(entry([released(20), announced]), true);
    assert.ok((await updates.impactsFor(siteId))[id], "the same start keeps the read");
    await updates.refreshFeed(entry([released(18), announced]), true);
    assert.equal(await saved(), daysAgo(18));
    assert.equal((await updates.impactsFor(siteId))[id], undefined);
  });

  it("reads the feed and measures a site before and after", async () => {
    const id = `t${unique()}`;
    const feed = (async () =>
      Response.json([
        {
          id,
          external_desc: "Test 2026 core update",
          begin: `${daysAgo(80)}T10:00:00+00:00`,
          end: `${daysAgo(66)}T10:00:00+00:00`,
          service_name: "Ranking",
        },
      ])) as unknown as typeof fetch;
    assert.equal(await updates.refreshFeed(feed, true), 1);
    const listed = (await updates.recentUpdates()).find((u) => u.id === id);
    assert.equal(listed?.kind, "core");

    const sub = `gu${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "U" });
    await database.exec("UPDATE users SET plan = 'starter' WHERE id = ?", [userId]);
    await accounts.saveGoogleConnection(userId, {
      accessToken: "token",
      refreshToken: "refresh",
      scope: "openid https://www.googleapis.com/auth/webmasters.readonly",
      expiresIn: 3600,
    });
    const siteUrl = `https://gu${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "starter", siteUrl);
    await database.exec("UPDATE sites SET gsc_property = ? WHERE id = ?", [`${siteUrl}/`, siteId]);

    // Before the update starts: fewer clicks; after: more.
    const begin = daysAgo(80);
    const gsc = (async (_u: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const afterWindow = body.startDate > begin;
      if (!body.dimensions)
        return Response.json({
          rows: [
            afterWindow
              ? { clicks: 1200, impressions: 20000, ctr: 0.06, position: 7.5 }
              : { clicks: 1000, impressions: 25000, ctr: 0.04, position: 9 },
          ],
        });
      if (body.dimensions[0] === "device")
        return Response.json({
          rows: afterWindow
            ? [{ keys: ["MOBILE"], clicks: 900, impressions: 15000, position: 7 }]
            : [{ keys: ["MOBILE"], clicks: 600, impressions: 18000, position: 9 }],
        });
      if (body.dimensions[0] === "country")
        return Response.json({
          rows: [{ keys: ["zaf"], clicks: 500, impressions: 9000, position: 8 }],
        });
      if (body.dimensions[0] === "page")
        return Response.json({
          rows: afterWindow
            ? [{ keys: [`${siteUrl}/guide`], clicks: 400, impressions: 5000, position: 4 }]
            : [{ keys: [`${siteUrl}/guide`], clicks: 150, impressions: 4000, position: 8 }],
        });
      return Response.json({
        rows: afterWindow
          ? [{ keys: ["lot size"], clicks: 90, impressions: 900, position: 3 }]
          : [{ keys: ["lot size"], clicks: 30, impressions: 800, position: 6 }],
      });
    }) as unknown as typeof fetch;

    const site = {
      id: siteId,
      user_id: userId,
      url: siteUrl,
      gsc_property: `${siteUrl}/`,
      ga4_property: null,
    };
    const update = listed!;
    const impact = await updates.measureUpdate(site, update, gsc);
    assert.ok(impact);
    assert.equal(impact.windows.final, true);
    assert.equal(impact.after.clicks, 1200);
    assert.equal(impact.pagesUp[0]?.key, `${siteUrl}/guide`);
    assert.equal(impact.searchesUp[0]?.key, "lot size");
    assert.equal(impact.ai, null);
    assert.deepEqual(impact.devices, [{ item: "mobile", before: 600, after: 900 }]);
    assert.deepEqual(impact.sections, [{ item: "/", before: 150, after: 400 }]);
    assert.deepEqual(impact.wonList, [`${siteUrl}/guide`]);
    assert.equal(impact.competitors, null, "no Competitors tab set up");

    const stored = await updates.impactsFor(siteId);
    assert.equal(stored[id]?.impact.before.clicks, 1000);
    // Final reads are kept: nothing more to measure for this update.
    const measured = await updates.fillSite(siteId, 5, gsc);
    assert.ok(measured >= 0);
    const again = await updates.impactsFor(siteId);
    assert.equal(again[id]?.computedAt, stored[id]?.computedAt);

    // A site whose Search Console data starts after the days before the update:
    // the update is not measured (it would compare against nothing).
    const sub2 = `gu${unique()}`;
    const user2 = await accounts.upsertGoogleUser({
      sub: sub2,
      email: `${sub2}@example.com`,
      name: "V",
    });
    await accounts.saveGoogleConnection(user2, {
      accessToken: "token",
      refreshToken: "refresh",
      scope: "openid https://www.googleapis.com/auth/webmasters.readonly",
      expiresIn: 3600,
    });
    const site2 = await sites.addSite(user2, "free", `https://gu${unique()}.example.com`);
    await database.exec("UPDATE sites SET gsc_property = ? WHERE id = ?", [`${siteUrl}/`, site2]);
    await database.exec(
      "INSERT INTO gsc_daily (site_id, day, clicks, impressions, ctr, position) VALUES (?, ?, 10, 100, 0.1, 5)",
      [site2, daysAgo(20)],
    );
    await updates.fillSite(site2, 20, gsc, true);
    assert.equal((await updates.impactsFor(site2))[id], undefined);
    // Once the data reaches back far enough, Free measures it too (last 12 months).
    await database.exec(
      "INSERT INTO gsc_daily (site_id, day, clicks, impressions, ctr, position) VALUES (?, ?, 10, 100, 0.1, 5)",
      [site2, daysAgo(200)],
    );
    await updates.fillSite(site2, 20, gsc, true);
    assert.equal((await updates.impactsFor(site2))[id]?.impact.after.clicks, 1200);

    await database.exec("DELETE FROM google_updates WHERE id = ?", [id]);
  });
});
