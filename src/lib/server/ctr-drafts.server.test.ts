// Integration tests for rewrite drafts saved by the AI assistant connector:
// failing drafts are refused, passing ones are saved once per keyword and page,
// listed for the user, and cleared when the user starts the test.
// Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const ctr = await import("./ctr.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("CTR rewrite drafts", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("saves only drafts that pass SOP-003 and clears them when the test starts", async () => {
    const sub = `dr${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "D" });
    await database.exec("UPDATE users SET plan = 'pro' WHERE id = ?", [userId]);
    const host = `dr${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    await database.exec("UPDATE sites SET gsc_property = ? WHERE id = ?", [
      `sc-domain:${host}`,
      siteId,
    ]);
    await accounts.saveGoogleConnection(userId, {
      accessToken: "token",
      refreshToken: "refresh",
      scope: "openid https://www.googleapis.com/auth/webmasters.readonly",
      expiresIn: 3600,
    });
    const page = `https://${host}/lot-size-calculator/`;
    // Search Console: the page ranks for the keyword. The live page itself
    // cannot be read in tests, so its current title and meta are empty.
    const f = (async () =>
      Response.json({
        rows: [{ keys: [page], clicks: 6, impressions: 2096, ctr: 0.003, position: 2.8 }],
      })) as unknown as typeof fetch;
    const keyword = "0.1 lot size in dollars";

    const failing = await ctr.saveDraft(
      userId,
      "pro",
      { keyword, pageUrl: page, newTitle: "Too short", newMeta: "Also short." },
      "assistant",
      f,
    );
    assert.equal(failing.draft, null);
    assert.ok(failing.checks.some((c) => !c.pass));

    await assert.rejects(
      ctr.saveDraft(
        userId,
        "pro",
        { keyword, pageUrl: `https://${host}/other/`, newTitle: "x", newMeta: "y" },
        "assistant",
        f,
      ),
      /does not rank/,
    );

    const title = "0.1 Lot Size in Dollars: Free Calculator for 2026 Trades";
    const meta =
      "See what a 0.1 lot size in dollars is worth per pip on any pair. Enter your balance and stop loss to get the right position size in seconds, free to use.";
    const saved = await ctr.saveDraft(
      userId,
      "pro",
      {
        keyword,
        pageUrl: page,
        newTitle: title,
        newMeta: meta,
        note: "Leads with the exact search.",
      },
      "assistant",
      f,
    );
    assert.equal(saved.draft?.newTitle, title);
    // Saving again replaces, never duplicates.
    await ctr.saveDraft(
      userId,
      "pro",
      { keyword, pageUrl: page, newTitle: title, newMeta: meta },
      "assistant",
      f,
    );
    const drafts = await ctr.listDrafts(userId);
    assert.equal(drafts.length, 1);
    assert.equal(drafts[0]?.pageUrl, page);

    await ctr.startTest(
      userId,
      "pro",
      { keyword, pageUrl: page, oldTitle: "", oldMeta: "", newTitle: title, newMeta: meta },
      f,
    );
    assert.equal((await ctr.listDrafts(userId)).length, 0);
  });
});
