// Integration test: stored Google data is deleted 30 days after Search Console
// is disconnected, uploads stay, and reconnecting stops the clock. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const purge = await import("./google-data-purge.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;
const count = async (sql: string, p: unknown[]) =>
  Number((await database.first<{ n: number }>(sql, p))?.n ?? 0);

describe("Google data deletion", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("leaves shared report links and AI write-ups for the owner to decide on", async () => {
    const sub = `gc${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "C" });
    const siteId = await sites.addSite(userId, "pro", `https://gc${unique()}.example.com`);
    const token = `share${unique()}`.slice(0, 32);
    await database.exec(
      "INSERT INTO report_shares (token, user_id, site_id, span, month, data) VALUES (?, ?, ?, 1, '2026-11', '{}')",
      [token, userId, siteId],
    );
    await database.exec(
      "INSERT INTO ai_insights (site_id, tab, data_hash, text, written_at) VALUES (?, 'gaps', ?, 'x', UTC_TIMESTAMP())",
      [siteId, "a".repeat(64)],
    );
    await database.exec(
      "INSERT INTO ai_reads (site_id, kind, subject, data_hash, text, written_at) VALUES (?, 'summary', 'm', ?, 'x', UTC_TIMESTAMP())",
      [siteId, "b".repeat(64)],
    );
    await purge.markDisconnected(userId, "gsc");
    await database.exec(
      "UPDATE users SET gsc_disconnected_at = UTC_TIMESTAMP() - INTERVAL 31 DAY WHERE id = ?",
      [userId],
    );
    await purge.purgeDisconnected();
    for (const table of ["report_shares", "ai_insights", "ai_reads"])
      assert.equal(
        await count(`SELECT COUNT(*) AS n FROM ${table} WHERE site_id = ?`, [siteId]),
        1,
        `${table} kept: disconnecting is not deleting`,
      );
  });

  it("keeps everything on a Disconnect click, pauses links and lets the owner delete", async () => {
    const mail = await import("./mail.server");
    const sent: string[] = [];
    mail.setSendHook(async (m) => {
      if (/Search Console/.test(m.subject)) sent.push(m.subject);
    });
    const sub = `gk${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "K" });
    const siteId = await sites.addSite(userId, "pro", `https://gk${unique()}.example.com`);
    await database.exec(
      "INSERT INTO gsc_daily (site_id, day, clicks, impressions, ctr, position) VALUES (?, UTC_DATE() - INTERVAL 3 DAY, 5, 50, 0.1, 4)",
      [siteId],
    );
    const token = `share${unique()}`.slice(0, 32);
    await database.exec(
      "INSERT INTO report_shares (token, user_id, site_id, span, month, data) VALUES (?, ?, ?, 1, '2026-11', '{}')",
      [token, userId, siteId],
    );
    const gsc = await import("./search-console.server");
    await gsc.disconnect(userId);
    const share = await import("./report-share.server");
    assert.deepEqual(await share.viewShare(token, null), { paused: true }, "link paused");
    let stored = await purge.storedData(userId);
    assert.equal(stored.deletesOn, null, "a click starts no deletion clock");
    assert.equal(stored.pausedLinks, 1);
    assert.ok(stored.hasData);
    assert.equal(sent.length, 0, "no deletion email for a click");

    assert.equal(await purge.resumeShares(userId), 1);
    assert.notDeepEqual(await share.viewShare(token, null), { paused: true }, "link back on");

    await purge.deleteSearchConsoleData(userId);
    stored = await purge.storedData(userId);
    assert.equal(stored.hasData, false, "everything deleted by the owner");
    assert.equal(await share.viewShare(token, null), null);
    mail.setSendHook(null);
  });

  it("a lapse starts the clock with an email, a reminder, then deletes the history only", async () => {
    const mail = await import("./mail.server");
    const sent: string[] = [];
    mail.setSendHook(async (m) => {
      if (/Search Console/.test(m.subject)) sent.push(m.subject);
    });
    const sub = `gl${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "L" });
    const siteId = await sites.addSite(userId, "pro", `https://gl${unique()}.example.com`);
    await database.exec(
      "INSERT INTO gsc_daily (site_id, day, clicks, impressions, ctr, position) VALUES (?, UTC_DATE() - INTERVAL 3 DAY, 5, 50, 0.1, 4)",
      [siteId],
    );
    await database.exec(
      "INSERT INTO ai_insights (site_id, tab, data_hash, text, written_at) VALUES (?, 'gaps', ?, 'x', UTC_TIMESTAMP())",
      [siteId, "c".repeat(64)],
    );
    await purge.markDisconnected(userId, "gsc");
    await purge.markDisconnected(userId, "gsc");
    assert.equal(sent.length, 1, "one email when the clock starts");
    assert.ok((await purge.storedData(userId)).deletesOn);

    await database.exec(
      "UPDATE users SET gsc_disconnected_at = UTC_TIMESTAMP() - INTERVAL 26 DAY WHERE id = ?",
      [userId],
    );
    await purge.purgeDisconnected();
    await purge.purgeDisconnected();
    assert.equal(sent.length, 2, "one reminder before day 30");
    assert.match(sent[1]!, /deleted on/);

    await database.exec(
      "UPDATE users SET gsc_disconnected_at = UTC_TIMESTAMP() - INTERVAL 31 DAY WHERE id = ?",
      [userId],
    );
    await purge.purgeDisconnected();
    assert.equal(await count("SELECT COUNT(*) AS n FROM gsc_daily WHERE site_id = ?", [siteId]), 0);
    assert.equal(
      await count("SELECT COUNT(*) AS n FROM ai_insights WHERE site_id = ?", [siteId]),
      1,
      "AI reads stay for the owner to decide",
    );
    mail.setSendHook(null);
  });

  it("deletes Search Console data 30 days after disconnecting, and not before", async () => {
    const sub = `gp${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "P" });
    const siteId = await sites.addSite(userId, "starter", `https://gp${unique()}.example.com`);
    await database.exec(
      "INSERT INTO gsc_daily (site_id, day, clicks, impressions, ctr, position) VALUES (?, UTC_DATE() - INTERVAL 3 DAY, 5, 50, 0.1, 4)",
      [siteId],
    );

    await purge.markDisconnected(userId, "gsc");
    await purge.purgeDisconnected();
    assert.equal(
      await count("SELECT COUNT(*) AS n FROM gsc_daily WHERE site_id = ?", [siteId]),
      1,
      "kept within 30 days",
    );

    await database.exec(
      "UPDATE users SET gsc_disconnected_at = UTC_TIMESTAMP() - INTERVAL 31 DAY WHERE id = ?",
      [userId],
    );
    await purge.purgeDisconnected();
    assert.equal(
      await count("SELECT COUNT(*) AS n FROM gsc_daily WHERE site_id = ?", [siteId]),
      0,
      "deleted after 30 days",
    );

    // Reconnecting clears the clock.
    await purge.markDisconnected(userId, "gsc");
    await accounts.saveGoogleConnection(userId, {
      accessToken: "t",
      scope: "https://www.googleapis.com/auth/webmasters.readonly",
      expiresIn: 3600,
    });
    assert.equal(
      await count(
        "SELECT COUNT(*) AS n FROM users WHERE id = ? AND gsc_disconnected_at IS NOT NULL",
        [userId],
      ),
      0,
    );
  });
});
