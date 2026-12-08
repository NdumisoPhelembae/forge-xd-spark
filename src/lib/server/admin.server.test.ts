// Integration test for the owner's admin: only admin emails get in, the
// overview counts accounts and activity, each account's consumption shows,
// removing an account needs its email typed and takes its data with it, and
// admins are emailed when someone signs up. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const admin = await import("./admin.server");
const dfs = await import("./dataforseo.server");
const mail = await import("./mail.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("who can open the admin", () => {
  it("is the owner list unless ADMIN_EMAILS is set", () => {
    delete process.env["ADMIN_EMAILS"];
    assert.equal(admin.isAdmin("Hello@ForgeXD.co.za"), true);
    assert.equal(admin.isAdmin("someone@example.com"), false);
    process.env["ADMIN_EMAILS"] = "boss@example.com";
    assert.equal(admin.isAdmin("boss@example.com"), true);
    assert.equal(admin.isAdmin("hello@forgexd.studio"), false);
    delete process.env["ADMIN_EMAILS"];
  });
});

describe("admin", { skip: !hasDb }, () => {
  after(async () => {
    mail.setSendHook(null);
    await database.closeDatabase();
  });

  it("emails admins on sign up, counts accounts, shows consumption and removes an account", async () => {
    const sent: Array<{ to: string; subject: string }> = [];
    mail.setSendHook(async (m) => {
      sent.push({ to: m.to, subject: m.subject });
    });
    const before = await admin.adminOverview();
    const sub = `ad${unique()}`;
    const email = `${sub}@example.com`;
    const userId = await accounts.upsertGoogleUser({ sub, email, name: "Ada" });
    // The sign up email goes out in the background.
    for (let i = 0; i < 50 && !sent.some((m) => m.subject.includes(email)); i += 1)
      await new Promise((r) => setTimeout(r, 20));
    const notice = sent.find((m) => m.subject === `[SEO Intelligence] New sign up: ${email}`);
    assert.ok(notice, "admins are told about the sign up");
    assert.ok(admin.adminEmails().includes(notice!.to));
    // Every admin is told, once.
    const want = admin.adminEmails().length;
    for (let i = 0; i < 200 && sent.filter((m) => m.subject.includes(email)).length < want; i += 1)
      await new Promise((r) => setTimeout(r, 20));
    assert.equal(sent.filter((m) => m.subject.includes(email)).length, want);
    // A second sign in is not a new sign up.
    sent.length = 0;
    await accounts.upsertGoogleUser({ sub, email, name: "Ada" });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(sent.filter((m) => m.subject.includes("New sign up")).length, 0);

    const token = await accounts.createSession(userId, "test");
    await accounts.userForSession(token);
    const siteId = await sites.addSite(userId, "free", `https://${sub}.example.com`);
    await dfs.recordSpend(userId, 0.25, "serp");

    const now = await admin.adminOverview();
    assert.equal(now.users.total, before.users.total + 1);
    assert.ok(now.users.new7 >= 1 && now.users.active7 >= 1);

    const list = await admin.adminUsers({ search: sub });
    assert.equal(list.total, 1);
    assert.equal(list.users[0]?.email, email);
    assert.equal(list.users[0]?.sites, 1);
    assert.equal(list.users[0]?.dataMonthUsd, 0.25);
    assert.ok(list.users[0]?.lastSeenAt);
    const detail = await admin.adminUser(userId);
    assert.deepEqual(detail?.dataByFeature, [{ feature: "serp", cost: 0.25 }]);
    assert.equal(detail?.sites.length, 1);

    // Removing needs the email typed exactly; admins cannot be removed.
    await assert.rejects(
      admin.removeUser("hello@forgexd.studio", userId, "wrong@example.com"),
      /exactly/,
    );
    await admin.removeUser("hello@forgexd.studio", userId, email.toUpperCase());
    assert.equal(await admin.adminUser(userId), null);
    assert.equal(
      await database.first("SELECT id FROM sites WHERE id = ?", [siteId]),
      null,
      "the account's sites go with it",
    );
    const logged = await database.first<{ detail: string }>(
      "SELECT detail FROM admin_log WHERE detail LIKE ? ORDER BY id DESC LIMIT 1",
      [`%${email}%`],
    );
    assert.ok(logged);
    const ownerSub = `ow${unique()}`;
    const ownerId = await accounts.upsertGoogleUser({
      sub: ownerSub,
      email: "hello@forgexd.studio",
      name: "Owner",
    });
    await assert.rejects(
      admin.removeUser("hello@forgexd.studio", ownerId, "hello@forgexd.studio"),
      /cannot be removed/,
    );
    await database.exec("DELETE FROM users WHERE id = ?", [ownerId]);
  });
});
