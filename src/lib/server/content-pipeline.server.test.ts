// Integration test for the content pipeline: a ready brief goes onto the
// calendar once, a calendar item carries a cluster tag, and the cluster shows
// what is planned for it. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const brief = await import("./brief.server");
const gaps = await import("./gaps.server");
const clusters = await import("./clusters.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("content pipeline", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("plans a brief, tags it with a cluster and shows it on the cluster", async () => {
    const sub = `cp${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "C" });
    const host = `cp${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    const user = { id: userId, plan: "pro" as const };

    const data = {
      keyword: "forex for beginners",
      intent: "Informational",
      country: "ZA",
      createdOn: "2026-12-01",
      yourPage: null,
      wordTarget: { min: 1200, typical: 1800 },
      mustCover: ["pips", "lots", "leverage"],
      fewCover: [],
      unanswered: ["Is forex legal in South Africa?"],
      questions: [],
      aiOverview: { shown: false, cited: [] },
      pages: [],
      links: [],
      rules: [],
    };
    const r = await database.exec(
      `INSERT INTO content_briefs (user_id, site_id, keyword, location, device, status, data)
       VALUES (?, ?, 'forex for beginners', 2710, 'desktop', 'ready', ?)`,
      [userId, siteId, JSON.stringify(data)],
    );
    const briefId = Number(r.insertId);

    const calId = await brief.briefToCalendar(user, siteId, briefId);
    assert.ok(calId > 0);
    assert.equal(await brief.briefToCalendar(user, siteId, briefId), calId, "planned only once");
    const [stored] = await brief.briefsFor(siteId);
    assert.equal(stored?.calendarId, calId);

    const item = (await gaps.listCalendar(user)).find((i) => i.id === calId)!;
    assert.equal(item.focusKeyword, "forex for beginners");
    assert.equal(item.headline, "Forex for beginners");
    assert.match(item.angle, /Is forex legal/);

    const clusterId = await clusters.createCluster(user, {
      name: "Forex basics",
      destination: `https://${host}/course`,
    });
    await gaps.updateCalendar(user, calId, { ...item, clusterId });
    assert.equal((await gaps.listCalendar(user)).find((i) => i.id === calId)?.clusterId, clusterId);

    const view = (await clusters.listClusters(user)).find((c) => c.id === clusterId);
    assert.equal(view?.planned?.[0]?.headline, "Forex for beginners");

    // A cluster from another site never sticks.
    await gaps.updateCalendar(user, calId, { ...item, clusterId: 999999999 });
    assert.equal((await gaps.listCalendar(user)).find((i) => i.id === calId)?.clusterId, null);
  });
});
