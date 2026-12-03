// Integration test for the Opportunities tab and the site summary row: the
// Search Console trends pull (two 28 day windows, by query and by page), the
// stored result, and the summary built from it with Site Health from the
// latest audit. Search Console is mocked. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const trends = await import("./gsc-trends.server");
const summary = await import("./site-summary.server");
const inspection = await import("./url-inspection.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("opportunities and site summary", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("pulls both windows, stores trends and builds the summary", async () => {
    const sub = `opp${unique()}`;
    const email = `${sub}@example.com`;
    const userId = await accounts.upsertGoogleUser({ sub, email, name: "O" });
    await database.exec("UPDATE users SET plan = 'starter' WHERE id = ?", [userId]);
    await accounts.saveGoogleConnection(userId, {
      accessToken: "token",
      refreshToken: "refresh",
      scope: "openid https://www.googleapis.com/auth/webmasters.readonly",
      expiresIn: 3600,
    });
    const siteUrl = `https://opp${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "starter", siteUrl);
    await database.exec("UPDATE sites SET gsc_property = ? WHERE id = ?", [`${siteUrl}/`, siteId]);

    const calls: Array<{ dimension: string; start: string }> = [];
    const dateCalls: Array<string | null> = [];
    const f = (async (u: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (String(u).includes("urlInspection")) {
        const notIndexed = String(body.inspectionUrl).endsWith("/b");
        return Response.json({
          inspectionResult: {
            indexStatusResult: notIndexed
              ? {
                  verdict: "NEUTRAL",
                  coverageState: "Crawled - currently not indexed",
                  lastCrawlTime: "2026-11-20T10:00:00Z",
                }
              : { verdict: "PASS", coverageState: "Submitted and indexed" },
          },
        });
      }
      if (body.dimensions.length === 2)
        return Response.json({
          rows: [{ keys: ["order block trading", `${siteUrl}/a`], impressions: 500 }],
        });
      if (body.dimensions[0] === "date") {
        // 16 months by day; the brand pull (with a query filter) gets a fifth of the clicks.
        dateCalls.push(body.dimensionFilterGroups?.[0]?.filters?.[0]?.expression ?? null);
        const branded = Boolean(body.dimensionFilterGroups);
        const out = [];
        for (let t = Date.parse(body.startDate); t <= Date.parse(body.endDate); t += 86_400_000)
          out.push({
            keys: [new Date(t).toISOString().slice(0, 10)],
            clicks: branded ? 2 : 10,
            impressions: 100,
          });
        return Response.json({ rows: out });
      }
      calls.push({ dimension: body.dimensions[0], start: body.startDate });
      // The current window starts within the last 40 days; the previous one before that.
      const recent = Date.parse(body.startDate) > Date.now() - 40 * 86_400_000;
      const rows =
        body.dimensions[0] === "query"
          ? recent
            ? [{ keys: ["order block trading"], clicks: 3, impressions: 500, position: 8 }]
            : [{ keys: ["order block trading"], clicks: 3, impressions: 200, position: 9 }]
          : recent
            ? [{ keys: [`${siteUrl}/a`], clicks: 10, impressions: 800, position: 9 }]
            : [{ keys: [`${siteUrl}/a`], clicks: 60, impressions: 900, position: 4 }];
      return Response.json({ rows });
    }) as typeof fetch;

    assert.equal(trends.trendsAvailable("free"), false);
    await assert.rejects(trends.refreshTrends(userId, "free", siteId, f));
    const stored = await trends.refreshTrends(userId, "starter", siteId, f);
    assert.equal(calls.length, 4); // plus one query and page request, answered before logging
    assert.ok(calls.some((c) => c.start === stored.trends.window.previousStart));
    assert.equal(stored.trends.quickWins[0]?.query, "order block trading");
    assert.equal(stored.trends.losingPages[0]?.clicksBefore, 60);
    assert.equal(stored.trends.rising[0]?.impressionsBefore, 200);
    assert.equal((await trends.latestTrends(siteId))?.trends.now.clicks, 10);

    assert.equal(stored.trends.quickWins[0]?.page, `${siteUrl}/a`);

    // Progress: weekly clicks over 16 months and brand searches with the brand pattern.
    assert.equal(dateCalls.length, 2);
    assert.ok(dateCalls.some((e) => e !== null && e.startsWith("(?i)(")));
    const weekly = stored.trends.weekly ?? [];
    assert.ok(weekly.length >= 66 && weekly.length <= 69, `weeks: ${weekly.length}`);
    assert.equal(weekly[0]?.clicks, 70);
    assert.ok((stored.trends.brand?.months.length ?? 0) >= 16);
    assert.equal(
      stored.trends.brand?.months.at(-2)?.clicks,
      2 * (stored.trends.brand?.months.at(-2)?.days ?? 0),
    );

    // The indexing check: pages from the crawl inventory with no impressions come first.
    await database.exec(
      "INSERT INTO site_pages (site_id, data, crawled_at) VALUES (?, ?, UTC_TIMESTAMP())",
      [
        siteId,
        JSON.stringify([
          { u: `${siteUrl}/a`, t: "A", l: [] },
          { u: `${siteUrl}/b`, t: "B", l: [0] },
        ]),
      ],
    );
    const again = await trends.refreshTrends(userId, "starter", siteId, f);
    assert.deepEqual(again.trends.inspect, [`${siteUrl}/b`, `${siteUrl}/a`]);
    assert.equal(await inspection.inspectSite(userId, siteId, f), 2);
    const idx = await inspection.indexingFor(siteId);
    assert.equal(idx?.checked, 2);
    assert.equal(idx?.notIndexed, 1);
    assert.equal(idx?.problems[0]?.url, `${siteUrl}/b`);
    assert.equal(idx?.problems[0]?.issue.key, "crawled");

    // A finished audit with one High issue on its only page.
    await database.exec(
      "INSERT INTO site_crawls (user_id, site_id, status, page_limit, result, finished_at) VALUES (?, ?, 'done', 100, ?, UTC_TIMESTAMP())",
      [
        userId,
        siteId,
        JSON.stringify({
          summary: {
            pagesCrawled: 1,
            htmlPages: 1,
            limitReached: false,
            robotsNote: "",
            sitemapPages: 0,
            counts: { Critical: 0, High: 1, Medium: 0 },
          },
          groups: [
            {
              type: "missing_meta",
              severity: "High",
              title: "Missing meta",
              impact: "",
              steps: [],
              week: 2,
              issues: [{ type: "missing_meta", severity: "High", url: `${siteUrl}/`, detail: "" }],
            },
          ],
          speed: [],
          speedCheckedAt: null,
          speedNote: "",
          cannibalisation: null,
        }),
      ],
    );
    const s = await summary.siteSummary({ id: userId, email, plan: "starter", role: "owner" });
    assert.equal(s.health?.value, 92);
    assert.equal(s.clicks?.value, 10);
    assert.equal(s.clicks?.before, 60);
    assert.equal(s.visibility, null);
    assert.equal(s.available.trends, true);
    assert.equal(s.available.matrix, false);
    // First steps: Search Console and audit done (adding the site is part of connecting);
    // the CTR test not yet; no competitor step on Starter; the connector step when the
    // person is known.
    assert.deepEqual(
      s.checklist.map((c) => [c.id, c.done]),
      [
        ["gsc", true],
        ["audit", true],
        ["ctr", false],
      ],
    );
    const withPerson = await summary.siteSummary({
      id: userId,
      email,
      plan: "starter",
      role: "owner",
      personId: userId,
    });
    assert.deepEqual(withPerson.checklist.at(-1), {
      ...withPerson.checklist.at(-1)!,
      id: "connector",
      done: false,
    });
  });
});
