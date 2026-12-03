// Integration test for This week: an action from stored trends, marking it
// done, and the check once four saved weeks follow. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { createHash, randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const actions = await import("./actions.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;
const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");
const mondayAgo = (weeks: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - weeks * 7);
  return d.toISOString().slice(0, 10);
};

describe("This week", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("lists, marks done and checks an action", async () => {
    const sub = `tw${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "W" });
    const siteUrl = `https://tw${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "starter", siteUrl);
    const page = `${siteUrl}/guide`;
    await database.exec(
      "INSERT INTO gsc_trends (site_id, data, fetched_at) VALUES (?, ?, UTC_TIMESTAMP())",
      [
        siteId,
        JSON.stringify({
          window: { start: "", end: "", previousStart: "", previousEnd: "" },
          now: { clicks: 0, impressions: 0, keywords: 0 },
          before: { clicks: 0, impressions: 0, keywords: 0 },
          quickWins: [],
          rising: [],
          losingPages: [
            {
              page,
              clicksNow: 40,
              clicksBefore: 100,
              positionNow: 9,
              positionBefore: 5,
              impressionsNow: 900,
              impressionsBefore: 1000,
            },
          ],
        }),
      ],
    );
    // Four saved weeks before today, 25 clicks a week for the page.
    for (const w of [4, 3, 2, 1])
      await database.exec(
        "INSERT INTO gsc_weekly_rows (site_id, week, dim, item_hash, item, clicks, impressions, position) VALUES (?, ?, 'page', ?, ?, 25, 300, 8)",
        [siteId, mondayAgo(w), sha1(page), page],
      );
    const user = { id: userId, plan: "starter" as const };
    const week = await actions.thisWeek(user);
    const losing = week.actions.find((a) => a.kind === "losing");
    assert.equal(losing?.title, "Find out why /guide is losing clicks");
    assert.equal(losing?.value, 60);

    await assert.rejects(
      actions.markDone(user, { key: "losing:nothing" }),
      /no longer on the list/,
    );
    await actions.markDone(user, { key: losing!.key });
    const after1 = await actions.thisWeek(user);
    assert.equal(
      after1.actions.some((a) => a.key === losing!.key),
      false,
      "done actions leave the list",
    );
    assert.equal(after1.done[0]?.check.verdict, "waiting");

    // 28 days later, with four weeks saved after the done date at 40 clicks a week.
    await database.exec(
      "UPDATE actions_done SET done_on = ?, check_on = UTC_DATE() WHERE site_id = ?",
      [mondayAgo(5), siteId],
    );
    await database.exec("DELETE FROM gsc_weekly_rows WHERE site_id = ?", [siteId]);
    for (const w of [8, 7, 6, 5])
      await database.exec(
        "INSERT INTO gsc_weekly_rows (site_id, week, dim, item_hash, item, clicks, impressions, position) VALUES (?, ?, 'page', ?, ?, 25, 300, 8)",
        [siteId, mondayAgo(w), sha1(page), page],
      );
    for (const w of [4, 3, 2, 1])
      await database.exec(
        "INSERT INTO gsc_weekly_rows (site_id, week, dim, item_hash, item, clicks, impressions, position) VALUES (?, ?, 'page', ?, ?, 40, 400, 6)",
        [siteId, mondayAgo(w), sha1(page), page],
      );
    await actions.checkDueActions();
    const done = await actions.doneFor(siteId);
    assert.equal(done[0]?.check.verdict, "better");
    assert.match(done[0]?.check.sentence ?? "", /clicks 100 → 160/);
  });
});
