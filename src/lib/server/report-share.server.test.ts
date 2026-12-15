// Integration test for shared reports: a frozen copy behind a link, views
// counted except the owner's and link previews, stopped links, email limits.
// Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const share = await import("./report-share.server");
const mail = await import("./mail.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("shared reports", { skip: !hasDb }, () => {
  after(async () => {
    mail.setSendHook(null);
    await database.closeDatabase();
  });

  it("shares a frozen copy, counts real views and emails the link", async () => {
    const sub = `rs${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "R" });
    const host = `rs${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    await database.exec("UPDATE sites SET gsc_property = ? WHERE id = ?", [
      `sc-domain:${host}`,
      siteId,
    ]);
    for (const day of ["2026-10-10", "2026-10-11"])
      await database.exec(
        "INSERT INTO gsc_daily (site_id, day, clicks, impressions, ctr, position) VALUES (?, ?, 50, 1000, 0.05, 6)",
        [siteId, day],
      );
    const user = { id: userId, plan: "pro" as const, email: `${sub}@example.com` };
    const s = await share.createShare(user, "2026-10", 1);
    const token = s.url.split("/r/")[1]!;
    assert.ok(token.length >= 20);

    const seen = await share.viewShare(token, userId);
    assert.ok(seen && "report" in seen);
    assert.equal(seen.report.now?.clicks, 100, "owner sees it");
    await share.viewShare(token, null, true);
    await share.viewShare(token, null);
    await share.viewShare(token, null);
    const [row] = await share.listShares(user);
    assert.equal(row?.views, 2, "owner and link previews not counted");
    assert.ok(row?.lastViewedAt);

    const sent: string[] = [];
    mail.setSendHook(async (m) => {
      sent.push(m.to);
    });
    assert.equal(await share.emailShare(user, s.id, "a@example.com, b@example.com", "Hi"), 2);
    assert.deepEqual(sent, ["a@example.com", "b@example.com"]);
    await assert.rejects(share.emailShare(user, s.id, "not an email", ""), /not an email address/);
    await assert.rejects(
      share.emailShare(user, s.id, "1@x.co,2@x.co,3@x.co,4@x.co,5@x.co,6@x.co", ""),
      /5 people/,
    );

    await share.revokeShare(user, s.id);
    assert.equal(await share.viewShare(token, null), null, "stopped links show nothing");
    await assert.rejects(share.emailShare(user, s.id, "a@example.com", ""), /stopped/);
  });
});
