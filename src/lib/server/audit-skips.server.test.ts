// Integration test for pages not meant for search (Ndumiso, 8 December 2026):
// a user marks pages "Not for search", the latest audit drops them at once, the
// choice is remembered and can be undone, and old audits drop the built-in
// ones (cart, checkout, paginated archives) once. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const audit = await import("./site-audit.server");
const { analyseCrawl } = await import("../site-audit");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("audit skips", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("drops marked pages from the latest audit, remembers them and can bring them back", async () => {
    const sub = `sk${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "S" });
    const host = `sk${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    const page = (path: string, title: string) => ({
      url: `https://${host}${path}`,
      status: 200,
      html: true,
      title,
      meta: "m".repeat(130) + path,
      depth: 1,
      inSitemap: false,
      linkedFrom: [],
      inlinks: 1,
    });
    const result = analyseCrawl({
      pages: [
        page("/", "Home"),
        page("/members/a/", ""),
        page("/cart/", "Cart"),
        page("/cart-2/", "Cart"),
      ],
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
    await database.exec(
      `INSERT INTO site_crawls (site_id, user_id, status, pages_done, page_limit, result, created_at, finished_at)
       VALUES (?, ?, 'done', 4, 10, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
      [siteId, userId, JSON.stringify(result)],
    );
    const user = { id: userId, plan: "pro" as const };
    const types = async () => {
      const state = await audit.auditState(user);
      return Object.fromEntries(
        (state.latest?.result.groups ?? []).map((g) => [g.type, g.issues.map((i) => i.url)]),
      );
    };
    // Before: the cart copies count as duplicates and the member page as a missing title.
    assert.ok((await types())["duplicate_title"]);

    await audit.refilterLatest(siteId);
    assert.equal((await types())["duplicate_title"], undefined, "built-in: cart pages");
    assert.deepEqual((await types())["missing_title"], [`https://${host}/members/a/`]);

    await audit.setSkip(user, "/members/*");
    assert.equal((await types())["missing_title"], undefined, "the user's pattern");
    assert.deepEqual(await audit.skipPatterns(siteId), ["/members/*"]);

    await assert.rejects(audit.setSkip(user, "/*"), /not the whole site/);

    await audit.setSkip(user, "/members/*", true);
    assert.deepEqual((await types())["missing_title"], [`https://${host}/members/a/`]);
  });
});
