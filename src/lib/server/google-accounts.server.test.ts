// Integration test: Search Console and Analytics can each come from a different
// Google account than the sign in, and are stored and read apart. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sc = await import("./search-console.server");
const analytics = await import("./analytics.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("Google accounts per connection", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("keeps Search Console and Analytics on their own Google accounts", async () => {
    const sub = `ga${unique()}`;
    const userId = await accounts.upsertGoogleUser({
      sub,
      email: "ghostxtraders@example.com",
      name: "G",
    });
    await accounts.saveGoogleConnection(userId, {
      accessToken: "sc-token",
      scope: "openid https://www.googleapis.com/auth/webmasters.readonly",
      expiresIn: 3600,
      email: "maphanga@example.com",
    });
    assert.equal(await analytics.analyticsConnected(userId), false);
    await accounts.saveGoogleConnection(
      userId,
      {
        accessToken: "ga-token",
        scope: "openid https://www.googleapis.com/auth/analytics.readonly",
        expiresIn: 3600,
        email: "other@example.com",
      },
      "analytics",
    );
    assert.equal(await analytics.analyticsConnected(userId), true);
    assert.equal(await sc.accessTokenFor(userId, fetch, "gsc"), "sc-token");
    assert.equal(await sc.accessTokenFor(userId, fetch, "analytics"), "ga-token");
    assert.deepEqual(await accounts.googleEmails(userId), {
      searchConsole: "maphanga@example.com",
      analytics: "other@example.com",
    });
    // No second ForgeXD account was made for the other Google accounts.
    const n = await database.first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM users WHERE email IN ('maphanga@example.com', 'other@example.com')",
    );
    assert.equal(Number(n?.n), 0);
  });
});
