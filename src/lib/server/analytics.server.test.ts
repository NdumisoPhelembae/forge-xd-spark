// Integration tests for the Analytics tab: who sees it, keeping Search
// Console and Analytics connections apart, choosing a property, reading the
// reports (against a fake Google), page changes lined up, and disconnecting.
// Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const ga4 = await import("./analytics.server");
const searchConsole = await import("./search-console.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;
const row = (dims: string[], metrics: number[]) => ({
  dimensionValues: dims.map((value) => ({ value })),
  metricValues: metrics.map((m) => ({ value: String(m) })),
});

describe("Google Analytics tab", () => {
  it("opens only to the owner accounts until GA4_PUBLIC is set", () => {
    const before = process.env["GA4_PUBLIC"];
    delete process.env["GA4_PUBLIC"];
    assert.equal(ga4.analyticsOpen("hello@forgexd.co.za", "free"), true);
    assert.equal(ga4.analyticsOpen("someone@example.com", "agency"), false);
    process.env["GA4_PUBLIC"] = "1";
    assert.equal(ga4.analyticsOpen("someone@example.com", "agency"), true);
    assert.equal(ga4.analyticsOpen("someone@example.com", "free"), false);
    if (before === undefined) delete process.env["GA4_PUBLIC"];
    else process.env["GA4_PUBLIC"] = before;
  });

  it("says what to fix from Google's error", () => {
    const disabled = ga4.googleError(
      403,
      JSON.stringify({
        error: {
          status: "PERMISSION_DENIED",
          message:
            "Google Analytics Admin API has not been used in project 1 before or it is disabled.",
          details: [{ reason: "SERVICE_DISABLED" }],
        },
      }),
      "https://analyticsadmin.googleapis.com/v1beta/accountSummaries",
    );
    assert.match(disabled.message, /Admin API is not enabled/);
    const scope = ga4.googleError(
      403,
      JSON.stringify({ error: { details: [{ reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }] } }),
      "https://analyticsdata.googleapis.com/v1beta/properties/1:runReport",
    );
    assert.equal(scope.code, "reconnect");
    assert.equal(ga4.googleError(403, "{}", "x").code, "no_property");
  });

  it("uses yesterday as the last whole day, and the 28 days before as the comparison", () => {
    const w = ga4.windows(new Date("2026-11-30T10:00:00Z"));
    assert.deepEqual(w, {
      start: "2026-11-02",
      end: "2026-11-29",
      prevStart: "2026-10-05",
      prevEnd: "2026-11-01",
    });
  });
});

describe("Google Analytics data", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("connects, reads reports, lines up page changes and disconnects", async () => {
    const sub = `ga${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "G" });
    // Analytics only: Search Console must not count as connected.
    await accounts.saveGoogleConnection(userId, {
      accessToken: "token",
      refreshToken: "refresh",
      scope: `openid email ${ga4.ANALYTICS_SCOPE}`,
      expiresIn: 3600,
    });
    assert.equal(await ga4.analyticsConnected(userId), true);
    assert.equal(await searchConsole.isConnected(userId), false);

    const host = `ga${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    await database.exec(
      `INSERT INTO page_changes (site_id, url, field, old_value, new_value, detected_on, source)
       VALUES (?, ?, 'title', 'Old', 'New', UTC_DATE() - INTERVAL 10 DAY, 'watch')`,
      [siteId, `https://${host}/guide`],
    );

    const bodies: Array<Record<string, unknown>> = [];
    const f = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("accountSummaries"))
        return Response.json({
          accountSummaries: [
            {
              displayName: "Client",
              propertySummaries: [{ property: "properties/123", displayName: "Client site" }],
            },
          ],
        });
      assert.ok(url.endsWith("/properties/123:runReport"), url);
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      bodies.push(body);
      const dims = (body["dimensions"] ?? []) as Array<{ name: string }>;
      if (dims[0]?.name === "sessionSource")
        return Response.json({
          rows: [
            row(["chatgpt.com", "/guide?utm_source=chatgpt.com", "now"], [7, 5, 1]),
            row(["perplexity.ai", "/guide", "now"], [2, 2, 0]),
            row(["chatgpt.com", "/guide", "before"], [3, 2, 0]),
          ],
        });
      if (dims[0]?.name === "landingPage")
        return Response.json({
          rows: [
            row(["/guide", "now"], [400, 260, 8]),
            row(["/pricing", "now"], [100, 70, 5]),
            row(["/guide", "before"], [300, 200, 6]),
          ],
        });
      return Response.json({ rows: [row([], [1200, 30])] });
    }) as typeof fetch;

    await assert.rejects(
      ga4.chooseGa4Property(userId, siteId, "properties/999", f),
      /not on your Google account/,
    );
    await ga4.chooseGa4Property(userId, siteId, "properties/123", f);
    assert.equal(bodies.length, 3, "three reports per read");

    const user = { id: userId, email: `${sub}@example.com`, plan: "pro" as const, role: "owner" };
    process.env["GA4_PUBLIC"] = "1";
    const state = await ga4.analyticsState(user, siteId);
    delete process.env["GA4_PUBLIC"];
    assert.equal(state.open, true);
    assert.equal(state.property?.name, "Client site (Client)");
    assert.equal(state.report?.ai.sessions, 9);
    assert.equal(state.report?.ai.prevSessions, 3);
    assert.deepEqual(state.report?.ai.pages[0]?.assistants, ["ChatGPT", "Perplexity"]);
    assert.equal(state.report?.organic.sessions, 500);
    assert.equal(state.report?.organic.keyEvents, 13);
    assert.equal(state.report?.organic.pages[0]?.prevSessions, 300);
    assert.equal(state.report?.propertyKeyEvents, 30);
    assert.equal(state.changes["/guide"]?.field, "title");
    assert.equal(state.canUpdate, false);
    await assert.rejects(ga4.updateNow(userId, siteId, f), /last 24 hours/);

    // Not open to an ordinary account while Google reviews the scope.
    const closed = await ga4.analyticsState({ ...user, email: "x@example.com" }, siteId);
    assert.equal(closed.open, false);
    assert.equal(closed.report, null);

    // Analytics alone: disconnecting removes the whole connection.
    await ga4.disconnectAnalytics(userId);
    assert.equal(await ga4.analyticsConnected(userId), false);
    const left = await database.first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM ga4_reports WHERE site_id = ?",
      [siteId],
    );
    assert.equal(Number(left?.n), 0);
  });

  it("keeps Search Console when Analytics is disconnected from a shared connection", async () => {
    const sub = `ga${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "G" });
    await accounts.saveGoogleConnection(userId, {
      accessToken: "token",
      refreshToken: "refresh",
      scope: `openid https://www.googleapis.com/auth/webmasters.readonly ${ga4.ANALYTICS_SCOPE}`,
      expiresIn: 3600,
    });
    const siteId = await sites.addSite(userId, "pro", `https://ga${unique()}.example.com`);
    await database.exec("UPDATE sites SET ga4_property = 'properties/5' WHERE id = ?", [siteId]);
    await ga4.disconnectAnalytics(userId);
    assert.equal(await searchConsole.isConnected(userId), true);
    assert.equal(await ga4.analyticsConnected(userId), false);
    const site = await database.first<{ ga4_property: string | null }>(
      "SELECT ga4_property FROM sites WHERE id = ?",
      [siteId],
    );
    assert.equal(site?.ga4_property, null);
  });
});
