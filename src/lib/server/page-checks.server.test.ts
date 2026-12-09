// A free audit run before signing up comes into the account: a new account
// gets the site added, the same audit claimed twice is kept once, and an audit
// of some other site is not saved. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const checks = await import("./page-checks.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("page checks", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("carries a free audit into the account", async () => {
    const sub = `pc${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "P" });
    const user = { id: userId, plan: "free" as const };
    const host = `pc${unique()}.example.com`;
    const audit = {
      url: `https://www.${host}/guide/`,
      keyphrase: "order block",
      score: 64,
      band: "Needs work",
      fixes: [{ title: "Keyphrase in title", message: "Add it." }],
      checkedAt: new Date(Date.now() - 60_000).toISOString(),
    };
    const first = await checks.claimFreeAudit(user, audit);
    assert.equal(first.saved && first.addedSite, true, "new account: site added");
    const again = await checks.claimFreeAudit(user, audit);
    assert.equal(again.saved && again.addedSite, false);
    const list = await checks.pageChecksFor(user);
    assert.equal(list.length, 1, "kept once");
    assert.equal(list[0]!.keyphrase, "order block");
    assert.equal(list[0]!.fixes[0]!.title, "Keyphrase in title");
    const listed = await sites.listSites(userId);
    assert.deepEqual(
      listed.map((s) => s.url),
      [host],
    );

    const other = await checks.claimFreeAudit(user, {
      ...audit,
      url: `https://other${unique()}.example.com/`,
    });
    assert.deepEqual(other, { saved: false, reason: "other_site" });
    assert.deepEqual(await checks.claimFreeAudit(user, { ...audit, score: 900 }), {
      saved: false,
      reason: "invalid",
    });
  });
});
