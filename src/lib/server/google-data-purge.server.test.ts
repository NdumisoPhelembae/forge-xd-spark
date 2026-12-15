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
