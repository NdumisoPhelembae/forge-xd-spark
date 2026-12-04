// Integration test for the monthly client report: whole months only, totals
// against the month before, what was done and page moves. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { createHash, randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const report = await import("./monthly-report.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;
const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");

describe("monthly report", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("builds a whole month with totals, work done and page moves", async () => {
    const sub = `mr${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "M" });
    const host = `mr${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    await database.exec("UPDATE sites SET gsc_property = ? WHERE id = ?", [
      `sc-domain:${host}`,
      siteId,
    ]);
    for (const [day, clicks] of [
      ["2026-09-10", 60],
      ["2026-09-11", 40],
      ["2026-10-10", 150],
      ["2026-10-11", 50],
    ] as const)
      await database.exec(
        "INSERT INTO gsc_daily (site_id, day, clicks, impressions, ctr, position) VALUES (?, ?, ?, 1000, 0.1, 5)",
        [siteId, day, clicks],
      );
    const page = `https://${host}/guide`;
    for (const [week, clicks] of [
      ["2026-09-07", 10],
      ["2026-10-05", 60],
    ] as const)
      await database.exec(
        "INSERT INTO gsc_weekly_rows (site_id, week, dim, item_hash, item, clicks, impressions, position) VALUES (?, ?, 'page', ?, ?, ?, 500, 5)",
        [siteId, week, sha1(page), page, clicks],
      );
    await database.exec(
      "INSERT INTO page_changes (site_id, url, field, old_value, new_value, detected_on, source) VALUES (?, ?, 'title', 'Old', 'New title', '2026-10-03', 'watch')",
      [siteId, page],
    );

    const user = { id: userId, plan: "pro" as const };
    const r = await report.monthlyReport(user, "2026-10");
    assert.deepEqual(r.months, ["2026-10", "2026-09"]);
    assert.equal(r.month, "2026-10");
    assert.equal(r.now?.clicks, 200);
    assert.equal(r.previous?.clicks, 100);
    assert.equal(r.did.length, 1);
    assert.equal(r.gained[0]?.page, page);
    assert.ok((r.gained[0]?.after ?? 0) > (r.gained[0]?.before ?? 0));

    const q = await report.monthlyReport(user, "2026-10", 3);
    assert.equal(q.span, 3);
    assert.equal(q.from, "2026-08");
    assert.equal(q.now?.clicks, 300, "August to October");
    assert.equal(q.previous, null, "nothing saved for May to July");
    const half = await report.monthlyReport(user, "2026-10", 1);
    assert.equal(half.previous?.days, 2);

    // Free reads the monthly report only.
    const free = await report.monthlyReport({ id: userId, plan: "free" }, "2026-10", 3);
    assert.equal(free.available, true);
    assert.equal(free.span, 1);
  });
});
