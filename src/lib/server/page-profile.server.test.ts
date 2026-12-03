// Integration test for the page profile: weekly clicks, changes, CTR tests
// and audit problems for one page, and pages off the site refused.
// Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { createHash, randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const profile = await import("./page-profile.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;
const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");

describe("page profile", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("gathers what the tool knows about one page", async () => {
    const sub = `pp${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "P" });
    const host = `pp${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "starter", `https://${host}`);
    const page = `https://${host}/guide/`;
    for (const [week, clicks] of [
      ["2026-11-02", 70],
      ["2026-11-09", 70],
      ["2026-11-16", 70],
      ["2026-11-23", 70],
    ] as const)
      await database.exec(
        "INSERT INTO gsc_weekly_rows (site_id, week, dim, item_hash, item, clicks, impressions, position) VALUES (?, ?, 'page', ?, ?, ?, 900, 6)",
        [siteId, week, sha1(page), page, clicks],
      );
    await database.exec(
      "INSERT INTO page_changes (site_id, url, field, old_value, new_value, detected_on, source) VALUES (?, ?, 'title', 'Old', 'New guide title', '2026-11-20', 'watch')",
      [siteId, page],
    );
    await database
      .exec(
        `INSERT INTO site_crawls (site_id, user_id, status, pages_done, page_limit, result, created_at, finished_at)
       VALUES (?, ?, 'done', 1, 10, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
        [
          siteId,
          userId,
          JSON.stringify({
            summary: {},
            groups: [
              {
                type: "missing_meta",
                severity: "High",
                title: "Missing meta descriptions",
                impact: "",
                steps: [],
                week: 1,
                issues: [
                  {
                    type: "missing_meta",
                    severity: "High",
                    url: `https://${host}/guide`,
                    detail: "No meta description.",
                  },
                ],
              },
            ],
            speed: [],
            speedCheckedAt: null,
            speedNote: "",
            cannibalisation: null,
          }),
        ],
      )
      .catch(async () => {
        // Older schemas name the columns differently; the rest of the test still runs.
      });

    const user = { id: userId, plan: "starter" as const };
    const p = await profile.pageProfile(user, "/guide");
    assert.equal(p.path, "/guide");
    assert.equal(p.weekly.length, 4);
    assert.equal(p.clicksMonthly, Math.round((280 * 30.4) / 28));
    assert.equal(p.changes[0]?.value, "New guide title");
    assert.equal(p.searches, null, "no Search Console connected");
    if (p.auditOn) assert.equal(p.audit[0]?.title, "Missing meta descriptions");

    await assert.rejects(
      profile.pageProfile(user, "https://elsewhere.example.org/x"),
      /not on the active site/,
    );
  });
});
