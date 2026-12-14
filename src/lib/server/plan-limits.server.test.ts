// Plan limits that must hold under pressure (15 December 2026): deleting and adding
// a site again does not reset its monthly crawls, and adding sites at the same moment
// cannot go past the plan's site limit. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const audit = await import("./site-audit.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

const deps = {
  fetchOnce: (async () => ({
    ok: true,
    status: 404,
    location: null,
    contentType: "text/html",
    body: "",
  })) as unknown as typeof import("../page-fetch.server").fetchOnce,
  fetchPage: (async () => ({
    ok: false,
    error: "none",
  })) as unknown as typeof import("../page-fetch.server").fetchPublicPage,
  fetch,
};

describe("plan limits", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("keeps counting a site's crawls after it is deleted and added again", async () => {
    const sub = `pl${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "P" });
    const user = { id: userId, plan: "pro" as const };
    const url = `https://pl${unique()}.invalid`;
    let siteId = await sites.addSite(userId, "pro", url);
    let used = 0;
    for (let i = 0; i < 10; i++) {
      try {
        const crawl = await audit.startCrawl(user, deps);
        // Finish it at once so the next one is not refused as already running.
        await database.exec("UPDATE site_crawls SET status = 'done' WHERE id = ?", [crawl]);
        used++;
      } catch (error) {
        assert.match(String(error), /used all/);
        break;
      }
    }
    assert.ok(used > 0, "the plan allows at least one crawl");
    await sites.removeSite(userId, siteId);
    siteId = await sites.addSite(userId, "pro", url);
    await assert.rejects(audit.startCrawl(user, deps), /used all/);
    await sites.removeSite(userId, siteId);
  });

  it("does not go past the site limit when sites are added at the same moment", async () => {
    const sub = `pl${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "P" });
    const { siteLimit } = await import("./addons.server");
    const limit = await siteLimit(userId, "pro");
    const results = await Promise.allSettled(
      Array.from({ length: limit + 6 }, () =>
        sites.addSite(userId, "pro", `https://pl${unique()}.invalid`),
      ),
    );
    const count = await database.first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM sites WHERE user_id = ?",
      [userId],
    );
    assert.ok(Number(count?.n) <= limit, `${count?.n} sites on a plan of ${limit}`);
    assert.ok(results.some((r) => r.status === "rejected"));
  });
});
