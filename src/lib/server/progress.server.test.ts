// Integration test for the Progress tab: events gathered from the site's
// logs, effects from weekly clicks, and setting a goal. Trends are stored
// directly. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const progress = await import("./progress.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;
const isoDaysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

describe("progress", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("lines up actions with weekly clicks and keeps a goal", async () => {
    const sub = `prog${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "P" });
    await database.exec("UPDATE users SET plan = 'starter' WHERE id = ?", [userId]);
    await accounts.saveGoogleConnection(userId, {
      accessToken: "token",
      refreshToken: "refresh",
      scope: "openid https://www.googleapis.com/auth/webmasters.readonly",
      expiresIn: 3600,
    });
    const siteUrl = `https://prog${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "starter", siteUrl);
    await database.exec("UPDATE sites SET gsc_property = ? WHERE id = ?", [`${siteUrl}/`, siteId]);

    // 20 weeks: 100 clicks a week, then 150 from week 10.
    const { weekOf } = await import("../progress");
    const firstWeek = weekOf(isoDaysAgo(20 * 7 + 7));
    const weekly = Array.from({ length: 20 }, (_, i) => {
      const d = new Date(`${firstWeek}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + i * 7);
      return { start: d.toISOString().slice(0, 10), clicks: i < 10 ? 100 : 150, impressions: 1000 };
    });
    await database.exec(
      "INSERT INTO gsc_trends (site_id, data, fetched_at) VALUES (?, ?, UTC_TIMESTAMP())",
      [
        siteId,
        JSON.stringify({
          window: { start: "", end: "", previousStart: "", previousEnd: "" },
          now: { clicks: 600, impressions: 4000, keywords: 10 },
          before: { clicks: 400, impressions: 4000, keywords: 10 },
          quickWins: [],
          losingPages: [],
          rising: [],
          inspect: [],
          landing: {},
          weekly,
        }),
      ],
    );
    const changeOn = weekly[10]!.start;
    await database.exec(
      `INSERT INTO page_changes (site_id, url, field, old_value, new_value, detected_on, source)
       VALUES (?, ?, 'title', 'Old', 'New title', ?, 'watch')`,
      [siteId, `${siteUrl}/guide`, changeOn],
    );
    await database.exec(
      `INSERT INTO calendar_items (user_id, site_id, headline, content_type, source, format, priority, status, publish_on)
       VALUES (?, ?, 'Lot size guide', 'Blog', 'manual', 'Guide', 'High', 'Published', ?)`,
      [userId, siteId, isoDaysAgo(3)],
    );

    const state = await progress.progressFor({ id: userId, plan: "starter" });
    assert.equal(state.available, true);
    assert.equal(state.updating, false);
    assert.equal(state.weekly.length, 20);
    const change = state.events.find((e) => e.kind === "change");
    assert.equal(change?.title, "Changed the title on /guide");
    // 4 weeks before at 100 a week against 4 after at 150.
    assert.deepEqual(change?.effect, { before: 400, after: 600, change: 0.5 });
    const post = state.events.find((e) => e.kind === "published");
    assert.equal(post?.title, 'Published "Lot size guide"');
    assert.equal(post?.effect, null, "too recent for an effect");

    await assert.rejects(
      progress.setGoal(
        { id: userId, plan: "starter" },
        { metric: "clicks", target: 500, targetDate: isoDaysAgo(-90) },
      ),
      /above your last 28 days/,
    );
    await progress.setGoal(
      { id: userId, plan: "starter" },
      { metric: "clicks", target: 900, targetDate: isoDaysAgo(-180) },
    );
    const withGoal = await progress.progressFor({ id: userId, plan: "starter" });
    assert.equal(withGoal.goal?.baseline, 600);
    assert.equal(withGoal.goal?.target, 900);
    assert.equal(withGoal.goal?.status.current, 600);
    assert.ok(withGoal.goal?.status.forecast);
    await progress.clearGoal({ id: userId });
    assert.equal((await progress.progressFor({ id: userId, plan: "starter" })).goal, null);

    const free = await progress.progressFor({ id: userId, plan: "free" });
    assert.equal(free.available, true, "Progress is on Free");
  });
});
