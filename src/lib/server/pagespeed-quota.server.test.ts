// Integration tests for the PageSpeed daily allowance: the counter stops at
// the cap, and speed checks that had to wait are finished on a later run and
// put into the site's latest audit. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const quota = await import("./api-quota.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const audit = await import("./site-audit.server");
const { analyseCrawl } = await import("../site-audit");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("PageSpeed daily allowance", { skip: !hasDb }, () => {
  after(async () => {
    delete process.env["PAGESPEED_DAILY_LIMIT"];
    await database.closeDatabase();
  });

  it("uses the Pacific date and stops at the cap", async () => {
    // 07:30 UTC on 1 December is still 30 November in Pacific time.
    assert.equal(quota.quotaDay(new Date("2026-12-01T07:30:00Z")), "2026-11-30");
    const day = new Date(`20${String(Date.now()).slice(-2)}-01-15T12:00:00Z`);
    process.env["PAGESPEED_DAILY_LIMIT"] = String((await quota.usedToday("pagespeed", day)) + 2);
    assert.equal(await quota.takeCall("pagespeed", day), true);
    assert.equal(await quota.takeCall("pagespeed", day), true);
    assert.equal(await quota.takeCall("pagespeed", day), false);
  });

  it("finishes waiting speed checks and updates the latest audit", async () => {
    const sub = `speed${unique()}`;
    const userId = await accounts.upsertGoogleUser({
      sub,
      email: `${sub}@example.com`,
      name: "Speed Test",
    });
    const siteId = await sites.addSite(userId, "agency", `https://speed${unique()}.example.com`);
    const pages = ["https://speed.example.com/a", "https://speed.example.com/b"];
    await database.exec(
      "INSERT INTO site_speed (site_id, data, note, checked_at, pending_urls) VALUES (?, '[]', '', UTC_TIMESTAMP(), ?)",
      [siteId, JSON.stringify(pages)],
    );
    const empty = analyseCrawl({
      pages: [],
      homeUrl: pages[0]!,
      homeBlocked: false,
      limitReached: false,
      robotsNote: "",
      sitemapPages: 0,
      speed: [],
      speedCheckedAt: null,
      speedNote: "",
      cannibalisation: null,
    });
    await database.exec(
      "INSERT INTO site_crawls (user_id, site_id, status, page_limit, result) VALUES (?, ?, 'done', 500, ?)",
      [userId, siteId, JSON.stringify(empty)],
    );

    process.env["GOOGLE_API_KEY"] ??= "test-key";
    // No real visitor data, and every lab test shows a slow page (LCP 5 s).
    const fake = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("chromeuxreport")) return new Response("{}", { status: 404 });
      return Response.json({
        lighthouseResult: {
          audits: {
            "largest-contentful-paint": { numericValue: 5000 },
            "first-contentful-paint": { numericValue: 2000 },
            "cumulative-layout-shift": { numericValue: 0.05 },
          },
        },
      });
    }) as typeof fetch;
    const deps = { fetch: fake } as unknown as import("./site-audit.server").Deps;

    // Only this site's checks wait, so earlier test runs cannot use the allowance.
    await database.exec("UPDATE site_speed SET pending_urls = NULL WHERE site_id <> ?", [siteId]);
    // Room for one lab test today: one page is checked, the other keeps waiting.
    process.env["PAGESPEED_DAILY_LIMIT"] = String((await quota.usedToday("pagespeed")) + 1);
    await audit.finishWaitingSpeed(deps, 1000);
    const half = await database.first<{ data: string; note: string; pending_urls: string | null }>(
      "SELECT data, note, pending_urls FROM site_speed WHERE site_id = ?",
      [siteId],
    );
    assert.equal(JSON.parse(half!.data).length, 1);
    assert.deepEqual(JSON.parse(half!.pending_urls!), [pages[1]]);
    assert.match(half!.note, /1 more page will be checked tomorrow/);
    const crawl = await database.first<{ result: string }>(
      "SELECT result FROM site_crawls WHERE site_id = ? ORDER BY id DESC LIMIT 1",
      [siteId],
    );
    const midway = JSON.parse(crawl!.result);
    assert.equal(midway.speed.length, 1);
    assert.equal(midway.groups[0].type, "slow_lcp");
    assert.equal(midway.summary.counts.Medium + midway.summary.counts.High, 1);

    // The next day's allowance: the second page is checked and nothing waits.
    process.env["PAGESPEED_DAILY_LIMIT"] = String((await quota.usedToday("pagespeed")) + 5);
    await audit.finishWaitingSpeed(deps, 1000);
    const done = await database.first<{ data: string; pending_urls: string | null }>(
      "SELECT data, pending_urls FROM site_speed WHERE site_id = ?",
      [siteId],
    );
    assert.equal(JSON.parse(done!.data).length, 2);
    assert.equal(done!.pending_urls, null);
    const final = await database.first<{ result: string }>(
      "SELECT result FROM site_crawls WHERE site_id = ? ORDER BY id DESC LIMIT 1",
      [siteId],
    );
    assert.equal(JSON.parse(final!.result).groups[0].issues.length, 2);
  });
});
