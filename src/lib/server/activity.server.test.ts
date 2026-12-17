// Account usage for the admin (17 December 2026): visits, tools and actions are
// recorded, and the admin views show them. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const activity = await import("./activity.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

describe("account usage", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("records visits with the device, tabs once a minute, and actions", async () => {
    const sub = `ua${unique()}`;
    const id = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "U" });
    const visit = (tab: string | null, ua = IPHONE) =>
      activity.recordVisit({
        personId: id,
        accountId: id,
        tab,
        userAgent: ua,
        width: 390,
        timeZone: "Africa/Johannesburg",
        language: "en-ZA",
      });
    await visit("gap");
    await visit("gap");
    await visit("ctr");
    await visit("../evil");
    await visit("gap", "Googlebot/2.1");
    await sites.addSite(id, "pro", `https://ua${unique()}.example.com`);

    const list = await database.rows<{ kind: string; name: string; device: string | null }>(
      "SELECT kind, name, device, browser, os, tz, lang FROM user_activity WHERE user_id = ? ORDER BY id",
      [id],
    );
    assert.deepEqual(
      list.map((r) => `${r.kind}:${r.name}`),
      ["visit:visit", "tab:gap", "tab:ctr", "action:site_added"],
    );
    const v = list[0] as unknown as Record<string, string>;
    assert.equal(v["device"], "mobile");
    assert.equal(v["browser"], "Safari");
    assert.equal(v["os"], "iOS");
    assert.equal(v["tz"], "Africa/Johannesburg");
    assert.equal(v["lang"], "en");

    // A visit starts again after 30 minutes without activity.
    await database.exec(
      "UPDATE user_activity SET at = UTC_TIMESTAMP() - INTERVAL 2 HOUR WHERE user_id = ?",
      [id],
    );
    await visit("gap");
    const visits = await database.first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM user_activity WHERE user_id = ? AND kind = 'visit'",
      [id],
    );
    assert.equal(Number(visits?.n), 2);

    const admin = await import("./admin.server");
    const detail = await admin.adminUser(id);
    assert.ok(detail);
    assert.equal(detail.usage.visitsAll, 2);
    assert.equal(detail.usage.devices[0]?.device, "mobile");
    assert.ok(detail.usage.tabs.some((t) => t.key === "gap"));
    assert.ok(detail.usage.timeline.some((t) => t.name === "site_added"));
    assert.equal(detail.sites[0]?.historyDays, 0);

    const usage = await import("./platform-usage.server");
    const report = await usage.platformUsage(30);
    assert.ok(report.hasData);
    assert.ok(report.totals.people >= 1);
    assert.ok(report.tabs.some((t) => t.key === "gap"));
    assert.ok(report.devices.some((d) => d.key === "mobile"));
    assert.ok((report.funnel[1]?.value ?? 0) >= 1, "added a site counted in the funnel");

    const withGsc = await admin.adminUsers({ search: `${sub}@example.com`, gsc: "yes" });
    assert.equal(withGsc.total, 0, "not connected, so not in the connected filter");
    const without = await admin.adminUsers({ search: `${sub}@example.com`, gsc: "no" });
    assert.equal(without.total, 1);
  });

  it("keeps sign ins, and shows Search Console numbers only with the owner's agreement", async () => {
    const sub = `us${unique()}`;
    const id = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "S" });
    await accounts.createSession(id, IPHONE, "203.0.113.9");
    await accounts.createSession(id, IPHONE, "not an ip");
    const siteId = await sites.addSite(id, "pro", `https://us${unique()}.example.com`);
    await database.exec("UPDATE sites SET gsc_property = 'sc-domain:x' WHERE id = ?", [siteId]);
    await database.exec(
      "INSERT INTO gsc_daily (site_id, day, clicks, impressions, ctr, position) VALUES (?, UTC_DATE() - INTERVAL 3 DAY, 7, 70, 0.1, 4), (?, UTC_DATE() - INTERVAL 40 DAY, 2, 20, 0.1, 4)",
      [siteId, siteId],
    );

    const admin = await import("./admin.server");
    let d = await admin.adminUser(id);
    assert.ok(d);
    assert.equal(d.signIns.length, 2);
    assert.equal(d.signIns[1]?.ip, "203.0.113.9");
    assert.equal(d.signIns[0]?.ip, null, "a bad address is not kept");
    assert.equal(d.signIns[1]?.userAgent, IPHONE);
    assert.equal(d.signIns[1]?.os, "iOS");
    assert.equal(d.traffic, null, "hidden without the owner's agreement");

    await database.exec("UPDATE users SET support_access_at = UTC_TIMESTAMP() WHERE id = ?", [id]);
    d = await admin.adminUser(id);
    assert.deepEqual(
      d?.traffic?.sites.map((s) => [s.clicks, s.impressions, s.prevClicks, s.prevImpressions]),
      [[7, 70, 2, 20]],
    );

    const old = await database.first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM sign_ins WHERE user_id = ?",
      [id],
    );
    await database.exec(
      "UPDATE sign_ins SET at = UTC_TIMESTAMP() - INTERVAL 13 MONTH WHERE user_id = ?",
      [id],
    );
    await activity.purgeOldActivity();
    const left = await database.first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM sign_ins WHERE user_id = ?",
      [id],
    );
    assert.equal(Number(old?.n), 2);
    assert.equal(Number(left?.n), 0, "sign ins go after 12 months");
  });

  it("deletes records older than 13 months", async () => {
    const sub = `uo${unique()}`;
    const id = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "O" });
    await activity.logAction(id, "crawl_started");
    await database.exec(
      "UPDATE user_activity SET at = UTC_TIMESTAMP() - INTERVAL 14 MONTH WHERE user_id = ?",
      [id],
    );
    await activity.purgeOldActivity();
    const left = await database.first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM user_activity WHERE user_id = ?",
      [id],
    );
    assert.equal(Number(left?.n), 0);
  });
});
