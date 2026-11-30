// Integration test for Citation Readiness picking pages automatically: the
// most linked content pages from the latest site audit when Search Console is
// not connected, never the homepage, accounts, carts or files.
// Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const citation = await import("./citation.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("Citation Readiness page picking", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("picks the most linked content pages from the site audit", async () => {
    const sub = `cp${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "C" });
    const host = `cp${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    const u = (path: string) => `https://${host}${path}`;
    // l lists the pages each page links to, by index.
    const pages = [
      { u: u("/"), t: "Home", l: [1, 2, 3, 4, 5, 6] },
      { u: u("/guide/"), t: "Guide", l: [2] },
      { u: u("/lot-size/"), t: "Lot size", l: [1] },
      { u: u("/my-account/"), t: "Account", l: [1, 2] },
      { u: u("/cart/"), t: "Cart", l: [2] },
      { u: u("/report.pdf"), t: "PDF", l: [] },
      { u: u("/about/"), t: "About", l: [] },
    ];
    assert.equal(await citation.topPages(userId, { id: siteId, url: `https://${host}` }), null);
    await database.exec(
      "INSERT INTO site_pages (site_id, data, crawled_at) VALUES (?, ?, UTC_TIMESTAMP())",
      [siteId, JSON.stringify(pages)],
    );
    const top = await citation.topPages(userId, { id: siteId, url: `https://${host}` }, 3);
    assert.deepEqual(top, {
      pick: "site_audit",
      urls: [u("/lot-size/"), u("/guide/"), u("/about/")],
    });
  });
});
