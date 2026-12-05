// Integration test for the Search Console archive: the 16 month fill, daily
// top ups, weekly snapshots, and starting again when the property changes.
// Search Console is mocked. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const archive = await import("./gsc-archive.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("Search Console archive", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("lists settled whole weeks, Monday first", () => {
    // Thursday 3 Dec 2026: the last whole week is Mon 23 Nov to Sun 29 Nov.
    const weeks = archive.settledWeeks("2026-12-03", 28);
    assert.deepEqual(weeks, ["2026-11-09", "2026-11-16", "2026-11-23"]);
  });

  it("fills 16 months, tops up daily, snapshots weeks and restarts on a new property", async () => {
    const sub = `ar${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "A" });
    await accounts.saveGoogleConnection(userId, {
      accessToken: "token",
      refreshToken: "refresh",
      scope: "openid https://www.googleapis.com/auth/webmasters.readonly",
      expiresIn: 3600,
    });
    const siteUrl = `https://ar${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "free", siteUrl);
    await database.exec("UPDATE sites SET gsc_property = ? WHERE id = ?", [`${siteUrl}/`, siteId]);

    const bodies: Array<Record<string, unknown>> = [];
    const f = (async (_u: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      bodies.push(body);
      const dims = body.dimensions as string[];
      const days: string[] = [];
      for (let t = Date.parse(body.startDate); t <= Date.parse(body.endDate); t += 86_400_000)
        days.push(new Date(t).toISOString().slice(0, 10));
      if (dims[0] === "date" && dims.length === 1)
        return Response.json({
          rows: days.map((d) => ({
            keys: [d],
            clicks: 10,
            impressions: 100,
            ctr: 0.1,
            position: 8,
          })),
        });
      if (dims[1] === "device")
        return Response.json({
          rows: days.flatMap((d) => [
            { keys: [d, "MOBILE"], clicks: 7, impressions: 70, position: 8 },
            { keys: [d, "DESKTOP"], clicks: 3, impressions: 30, position: 7 },
          ]),
        });
      if (dims[1] === "country")
        return Response.json({
          rows: days.map((d) => ({ keys: [d, "zaf"], clicks: 10, impressions: 100, position: 8 })),
        });
      if (dims[0] === "page")
        return Response.json({
          rows: [{ keys: [`${siteUrl}/guide`], clicks: 50, impressions: 500, position: 4 }],
        });
      return Response.json({
        rows: [{ keys: ["lot size"], clicks: 20, impressions: 300, position: 3 }],
      });
    }) as unknown as typeof fetch;

    await archive.archiveSite(siteId, f);
    const days = await archive.dailyTotals(siteId, "2000-01-01");
    assert.equal(days.length, archive.BACKFILL_DAYS);
    assert.equal(days[0]?.position, 8);
    const devices = await archive.splitTotals(siteId, "device", "2000-01-01", "2100-01-01");
    assert.deepEqual(
      devices.map((d) => d.item),
      ["mobile", "desktop"],
    );
    const weeks = await database.first<{ n: number }>(
      "SELECT COUNT(DISTINCT week) AS n FROM gsc_weekly_rows WHERE site_id = ?",
      [siteId],
    );
    assert.equal(Number(weeks?.n), 10, "10 weeks per run");

    // A second run soon after: no daily pull, 10 more weeks.
    bodies.length = 0;
    await archive.archiveSite(siteId, f);
    assert.ok(bodies.every((b) => (b["dimensions"] as string[])[0] !== "date"));
    const more = await database.first<{ n: number }>(
      "SELECT COUNT(DISTINCT week) AS n FROM gsc_weekly_rows WHERE site_id = ?",
      [siteId],
    );
    assert.equal(Number(more?.n), 20);

    // The property changes: the old data goes and the fill starts again.
    await database.exec("UPDATE sites SET gsc_property = ? WHERE id = ?", [
      `sc-domain:${siteUrl.slice(8)}`,
      siteId,
    ]);
    await archive.archiveSite(siteId, f);
    const again = await database.first<{ n: number }>(
      "SELECT COUNT(DISTINCT week) AS n FROM gsc_weekly_rows WHERE site_id = ?",
      [siteId],
    );
    assert.equal(Number(again?.n), 10);
    assert.equal(await archive.archiveStart(siteId), days[0]?.date);

    // A history that starts well after Google's 16 months is asked for again in full with
    // the daily top up, so a short first fill heals itself.
    await database.exec("DELETE FROM gsc_daily WHERE site_id = ? AND day < ?", [
      siteId,
      days[days.length - 20]!.date,
    ]);
    await database.exec(
      "UPDATE gsc_archive_state SET daily_at = UTC_TIMESTAMP() - INTERVAL 2 DAY WHERE site_id = ?",
      [siteId],
    );
    await archive.archiveSite(siteId, f);
    assert.equal(await archive.archiveStart(siteId), days[0]?.date);
    assert.equal((await archive.dailyTotals(siteId, "2000-01-01")).length, archive.BACKFILL_DAYS);
  });
});
