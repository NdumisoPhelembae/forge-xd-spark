// Content groups (8 December 2026): four weeks against the four before from the
// weekly archive, the owner's own groups, and files that earn clicks.
// Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const groups = await import("./content-groups.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;
const monday = (weeksAgo: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 7 * weeksAgo);
  return d.toISOString().slice(0, 10);
};

describe("content groups", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("compares four weeks with the four before, by group, and keeps the owner's groups", async () => {
    const sub = `cg${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "G" });
    const host = `cg${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    await database
      .exec("UPDATE users SET active_site_id = ? WHERE id = ?", [siteId, userId])
      .catch(() => undefined);
    const row = (week: number, dim: string, item: string, clicks: number) =>
      database.exec(
        `INSERT INTO gsc_weekly_rows (site_id, week, dim, item_hash, item, clicks, impressions, position)
         VALUES (?, ?, ?, SHA1(?), ?, ?, ?, 4)`,
        [siteId, monday(week), dim, item, item, clicks, clicks * 10],
      );
    for (let w = 1; w <= 8; w++) {
      const recent = w <= 4;
      await row(w, "page", `https://${host}/courses/a/`, recent ? 30 : 10);
      await row(w, "page", `https://${host}/courses/b/`, 5);
      await row(w, "page", `https://${host}/courses/c/`, 5);
      await row(w, "page", `https://${host}/uploads/guide.pdf`, 20);
      await row(w, "query", "learn order blocks", recent ? 2 : 8);
    }
    const state = await groups.groupsForSite(userId, siteId);
    assert.ok(state.windows?.prev, "eight weeks: a comparison");
    const courses = state.pages.find((g) => g.name === "Courses")!;
    assert.equal(courses.now.clicks, 160);
    assert.equal(courses.prev.clicks, 80);
    assert.equal(courses.trend, "growing");
    assert.equal(courses.lead, `https://${host}/courses/a/`);
    assert.equal(state.files?.count, 1);
    assert.equal(state.files?.clicks, 80);
    // Decay: full months only, starting with the first month the archive has.
    assert.ok(state.decay && state.decay.months.length >= 1);
    assert.ok(!state.decay.months.includes(new Date().toISOString().slice(0, 7)), "not this month");
    assert.ok(state.decay.rows.some((r) => r.page === `https://${host}/courses/a/`));

    const user = { id: userId };
    await assert.rejects(groups.saveGroup(user, { name: "All", patterns: ["/*"] }), /whole site/);
    await groups.saveGroup(user, { name: "Course A", patterns: ["/courses/a/"] });
    const again = await groups.groupsForSite(userId, siteId);
    assert.equal(again.rules.length, 1);
    assert.equal(again.pages.find((g) => g.name === "Course A")?.count, 1);
    assert.equal(
      again.pages.find((g) => g.name === "Courses"),
      undefined,
      "two pages left is not a section",
    );
    await groups.deleteGroup(user, again.rules[0]!.id!);
    assert.equal((await groups.rulesFor(siteId)).length, 0);
  });
});
