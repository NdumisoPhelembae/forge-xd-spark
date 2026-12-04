// Integration test for the Google updates tab: Free gets it all except the client report
// access, and notes on the graph. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const tab = await import("./updates-tab.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("Google updates tab", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("gives every plan the full history, the client report from Pro, and keeps notes", async () => {
    const sub = `ut${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "T" });
    await accounts.saveGoogleConnection(userId, {
      accessToken: "token",
      refreshToken: "refresh",
      scope: "openid https://www.googleapis.com/auth/webmasters.readonly",
      expiresIn: 3600,
    });
    const siteUrl = `https://ut${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "free", siteUrl);
    await database.exec("UPDATE sites SET gsc_property = ? WHERE id = ?", [`${siteUrl}/`, siteId]);
    // A year of saved days, so the archive is not filled in the background.
    await database.exec(
      "INSERT INTO gsc_archive_state (site_id, property, backfilled_at, daily_at) VALUES (?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())",
      [siteId, `${siteUrl}/`],
    );
    for (let i = 365; i >= 3; i--)
      await database.exec(
        "INSERT INTO gsc_daily (site_id, day, clicks, impressions, ctr, position) VALUES (?, UTC_DATE() - INTERVAL ? DAY, 10, 100, 0.1, 8)",
        [siteId, i],
      );

    const free = await tab.updatesTabFor({ id: userId, plan: "free" });
    assert.equal(free.access, "full");
    assert.equal(free.report, false, "no client report on Free");
    assert.equal(free.days.length, 363);
    const pro = await tab.updatesTabFor({ id: userId, plan: "pro" });
    assert.equal(pro.access, "full");
    assert.equal(pro.report, true);
    assert.equal(pro.days.length, 363);

    const user = { id: userId, plan: "starter" as const };
    await assert.rejects(
      tab.addNote(user, { on: "2099-01-01", text: "Future" }),
      /days that have happened/,
    );
    await assert.rejects(tab.addNote(user, { on: "2026-10-01", text: " " }), /Write what happened/);
    await tab.addNote(user, { on: "2026-10-01", text: "Moved to new hosting" });
    const notes = await tab.notesFor(siteId);
    assert.deepEqual(
      notes.map((n) => [n.on, n.text]),
      [["2026-10-01", "Moved to new hosting"]],
    );
    await tab.deleteNote(user, notes[0]!.id);
    assert.equal((await tab.notesFor(siteId)).length, 0);
  });
});
