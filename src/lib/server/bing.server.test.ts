// Bing Webmaster Tools (8 December 2026): dates, site matching, the daily read
// kept apart from Google, and disconnecting removes the stored numbers.
// The database part is skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it, test } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");
process.env["BING_CLIENT_ID"] ??= "test-client";
process.env["BING_CLIENT_SECRET"] ??= "test-secret";

const bing = await import("./bing.server");

test("Bing's /Date()/ values become calendar days in the site's own time", () => {
  assert.equal(bing.bingDay("/Date(1399014000000-0700)/"), "2014-05-02");
  assert.equal(bing.bingDay("/Date(1765152000000)/"), "2025-12-08");
  assert.equal(bing.bingDay("not a date"), null);
});

test("each site matches its verified Bing site, preferring https and the same www form", () => {
  const list = [
    { Url: "http://example.com/", IsVerified: true },
    { Url: "https://www.example.com/", IsVerified: true },
    { Url: "https://example.com/", IsVerified: true },
    { Url: "https://other.com/", IsVerified: true },
    { Url: "https://unverified.com/", IsVerified: false },
  ];
  assert.equal(bing.matchBingSite("https://example.com", list), "https://example.com/");
  assert.equal(bing.matchBingSite("https://www.example.com", list), "https://www.example.com/");
  assert.equal(bing.matchBingSite("https://unverified.com", list), null);
  assert.equal(bing.matchBingSite("https://nothere.com", list), null);
});

const database = hasDb ? await import("./db.server") : null;

describe("Bing data", { skip: !hasDb }, () => {
  after(async () => {
    await database?.closeDatabase();
  });

  it("reads daily clicks and weekly searches, then removes them on disconnect", async () => {
    const accounts = await import("./accounts.server");
    const sites = await import("./sites.server");
    const { encrypt } = await import("./crypto.server");
    const sub = `bg${Date.now()}${Math.random().toString().slice(2, 7)}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "B" });
    const host = `${sub}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    await database!.exec(
      "INSERT INTO bing_connections (user_id, access_token_enc, expires_at, created_at) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL 1 HOUR, UTC_TIMESTAMP())",
      [userId, encrypt("token-1")],
    );
    const day = (n: number) => `/Date(${Date.UTC(2026, 10, 1) + n * 86_400_000})/`;
    const calls: string[] = [];
    const f = (async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      calls.push(u.split("?")[0]!.split("/").pop()!);
      assert.equal((init?.headers as Record<string, string>)["authorization"], "Bearer token-1");
      const d = u.includes("GetUserSites")
        ? [{ Url: `https://${host}/`, IsVerified: true }]
        : u.includes("GetRankAndTrafficStats")
          ? Array.from({ length: 10 }, (_, i) => ({ Date: day(i), Clicks: 3, Impressions: 40 }))
          : u.includes("GetQueryStats")
            ? [
                {
                  Query: "order block",
                  Date: day(7),
                  Clicks: 5,
                  Impressions: 50,
                  AvgImpressionPosition: 4,
                },
                {
                  Query: "order block",
                  Date: day(7),
                  Clicks: 1,
                  Impressions: 50,
                  AvgImpressionPosition: 6,
                },
              ]
            : [
                {
                  Query: `https://${host}/a/`,
                  Date: day(7),
                  Clicks: 6,
                  Impressions: 100,
                  AvgImpressionPosition: 5,
                },
              ];
      return new Response(JSON.stringify({ d }), { status: 200 });
    }) as typeof fetch;

    assert.equal(await bing.matchSites(userId, f), 1);
    await bing.syncSite(siteId, f);
    const daily = await database!.first<{ n: number; c: number }>(
      "SELECT COUNT(*) AS n, SUM(clicks) AS c FROM bing_daily WHERE site_id = ?",
      [siteId],
    );
    assert.deepEqual([Number(daily!.n), Number(daily!.c)], [10, 30]);
    const q = await database!.first<{ clicks: number; impressions: number; position: number }>(
      "SELECT clicks, impressions, position FROM bing_weekly_rows WHERE site_id = ? AND dim = 'query'",
      [siteId],
    );
    assert.equal(Number(q!.clicks), 6, "the same search in one week is added up");
    assert.equal(Number(q!.impressions), 100);
    assert.equal(Number(q!.position), 5, "position weighted by impressions");
    const gsc = await database!.first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM gsc_daily WHERE site_id = ?",
      [siteId],
    );
    assert.equal(Number(gsc!.n), 0, "Bing never lands in Google's tables");
    const state = await bing.bingState(userId, siteId);
    assert.equal(state.connected, true);
    assert.equal(state.site?.top[0]?.query, "order block");

    await bing.disconnectBing(userId);
    const left = await database!.first<{ n: number }>(
      "SELECT (SELECT COUNT(*) FROM bing_daily WHERE site_id = ?) + (SELECT COUNT(*) FROM bing_weekly_rows WHERE site_id = ?) AS n",
      [siteId, siteId],
    );
    assert.equal(Number(left!.n), 0);
    assert.equal((await bing.bingState(userId, siteId)).connected, false);
  });
});
