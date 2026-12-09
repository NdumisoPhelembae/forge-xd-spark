// Overview cards and Site Health trend lines (9 December 2026): cards come only
// from stored data and skip areas with nothing yet; each audit's score is worked
// out once and kept. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const cards = await import("./overview-cards.server");
const summary = await import("./site-summary.server");
const { analyseCrawl } = await import("../site-audit");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("overview cards", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("shows only areas with data, and keeps each audit's health score", async () => {
    const sub = `oc${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "O" });
    await database.exec("UPDATE users SET plan = 'pro' WHERE id = ?", [userId]);
    const host = `oc${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    const user = { id: userId, email: `${sub}@example.com`, plan: "pro" as const };
    assert.deepEqual(await cards.overviewCards(user), [], "nothing stored yet");

    const audit = (titles: string[]) =>
      analyseCrawl({
        pages: titles.map((t, i) => ({
          url: `https://${host}/p${i}/`,
          status: 200,
          html: true,
          title: t,
          meta: "m".repeat(130) + i,
          depth: 1,
          inSitemap: false,
          linkedFrom: [],
          inlinks: 1,
        })),
        homeUrl: `https://${host}/`,
        homeBlocked: false,
        limitReached: false,
        robotsNote: "",
        sitemapPages: 0,
        speed: [],
        speedCheckedAt: null,
        speedNote: "",
        cannibalisation: null,
      });
    // Three audits: worse, then better, then best.
    for (const titles of [
      ["", "", "Same", "Same"],
      ["", "One", "Two", "Three"],
      ["Home page title here", "One page title here", "Two page title here", "Three page title"],
    ])
      await database.exec(
        `INSERT INTO site_crawls (site_id, user_id, status, pages_done, page_limit, result, created_at, finished_at)
         VALUES (?, ?, 'done', 4, 10, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
        [siteId, userId, JSON.stringify(audit(titles))],
      );
    await database.exec(
      `INSERT INTO ctr_tests (user_id, site_id, keyword, page_url, old_title, old_meta, new_title, new_meta, started_on, measure_on, status)
       VALUES (?, ?, 'a', 'https://x/a', 'o', 'o', 'n', 'n', UTC_DATE(), UTC_DATE(), 'on_track'),
              (?, ?, 'b', 'https://x/b', 'o', 'o', 'n', 'n', UTC_DATE(), UTC_DATE(), 'rewrite'),
              (?, ?, 'c', 'https://x/c', 'o', 'o', 'n', 'n', UTC_DATE(), UTC_DATE(), 'testing')`,
      [userId, siteId, userId, siteId, userId, siteId],
    );

    const list = await cards.overviewCards(user);
    assert.deepEqual(
      list.map((c) => c.id),
      ["ctr", "audit"],
    );
    assert.equal(list[0]!.value, "1 of 2");
    assert.match(list[0]!.detail, /1 still running/);

    const trend = await summary.healthTrend(siteId);
    assert.equal(trend.length, 3);
    assert.ok(trend[2]! >= trend[0]!, "oldest first, improving");
    const kept = await database.rows<{ health_score: number | null }>(
      "SELECT health_score FROM site_crawls WHERE site_id = ?",
      [siteId],
    );
    assert.ok(
      kept.every((k) => k.health_score !== null),
      "scores kept for next time",
    );
  });
});
