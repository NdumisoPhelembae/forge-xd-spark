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
    assert.equal(ga4.analyticsOpen("hello@forgexd.studio", "free"), true);
    assert.equal(ga4.analyticsOpen("someone@example.com", "agency"), false);
    process.env["GA4_PUBLIC"] = "1";
    assert.equal(ga4.analyticsOpen("someone@example.com", "agency"), true);
    assert.equal(
      ga4.analyticsOpen("someone@example.com", "free"),
      true,
      "Free can connect Analytics",
    );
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
      if (dims[0]?.name === "yearMonth" && dims.length === 3) {
        const last = new Date();
        last.setUTCDate(0);
        const ym = last.toISOString().slice(0, 7).replace("-", "");
        return Response.json({
          rows: [
            row([ym, "Organic Search", "google"], [500, 0.1, 0]),
            row([ym, "Referral", "chatgpt.com"], [20, 0.25, 0]),
            row([ym, "Paid Search", "google"], [100, 0.05, 250]),
          ],
        });
      }
      // Google Ads is not linked: the spend report fails, and the read carries on.
      if (dims[0]?.name === "yearMonth") return new Response("{}", { status: 400 });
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
    assert.equal(
      bodies.length,
      6,
      "six reports per read: AI, search, search's last 7 days, totals, channels and ad spend",
    );
    const stored = await ga4.latestReportFor(siteId);
    assert.equal(stored?.organic.recent?.sessions, 1200, "the last 7 days are read on their own");
    const channels = stored?.channels;
    assert.ok(channels, "sales by channel stored with the report");
    assert.equal(channels.months.length, 12);
    assert.deepEqual(
      channels.byChannel.map((c) => [c.key, c.total.leads, c.total.revenue]),
      [
        ["google", 50, 0],
        ["ai", 5, 0],
        ["paid", 5, 250],
      ],
    );
    assert.equal(channels.adCost, null, "no Ads link, no spend");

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

  it("prices missed clicks in leads and judges CTR test visitors", { skip: !hasDb }, async () => {
    const sub = `ga${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "G" });
    await database.exec("UPDATE users SET plan = 'pro' WHERE id = ?", [userId]);
    await accounts.saveGoogleConnection(userId, {
      accessToken: "token",
      refreshToken: "refresh",
      scope: `openid https://www.googleapis.com/auth/webmasters.readonly ${ga4.ANALYTICS_SCOPE}`,
      expiresIn: 3600,
    });
    const host = `ga${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    await database.exec("UPDATE sites SET ga4_property = 'properties/77' WHERE id = ?", [siteId]);
    const report = {
      start: "2026-11-01",
      end: "2026-11-28",
      ai: { sessions: 0, prevSessions: 0, engaged: 0, keyEvents: 0, assistants: [], pages: [] },
      organic: {
        sessions: 1000,
        prevSessions: 900,
        keyEvents: 20,
        keySessions: 20,
        pages: [
          {
            page: "/course/",
            sessions: 200,
            prevSessions: 150,
            engaged: 120,
            keyEvents: 30,
            keySessions: 10,
          },
        ],
      },
      propertyKeyEvents: 40,
      propertySessions: 2000,
    };
    await database.exec(
      "INSERT INTO ga4_reports (site_id, property, end_on, data, fetched_at) VALUES (?, 'properties/77', '2026-11-28', ?, UTC_TIMESTAMP())",
      [siteId, JSON.stringify(report)],
    );
    await database.exec(
      "INSERT INTO gsc_trends (site_id, data, fetched_at) VALUES (?, ?, UTC_TIMESTAMP())",
      [
        siteId,
        JSON.stringify({
          window: { start: "", end: "", previousStart: "", previousEnd: "" },
          now: {},
          before: {},
          quickWins: [],
          losingPages: [],
          rising: [],
          landing: { "forex course": `https://${host}/course` },
        }),
      ],
    );
    const gap = {
      id: 1,
      site: { id: siteId, url: host },
      source: "search_console" as const,
      settings: { brandTerms: [], cpc: 0, months: 1, minImpressions: 0 },
      createdAt: new Date().toISOString(),
      rows: [
        { query: "forex course", clicks: 10, impressions: 1000, ctr: 0.01, position: 2 },
        { query: "trading tips", clicks: 5, impressions: 1000, ctr: 0.005, position: 3 },
      ],
    } as unknown as import("./reports.server").StoredGapReport;
    const user = { id: userId, email: `${sub}@example.com`, plan: "pro" as const };
    const { leadsFor } = await import("./missed-leads.server");
    assert.equal(await leadsFor(user, gap), undefined, "closed until GA4_PUBLIC");
    process.env["GA4_PUBLIC"] = "1";
    try {
      const leads = await leadsFor(user, gap);
      assert.equal(leads?.status, "ok");
      if (leads?.status !== "ok") return;
      // forex course: 140 missed clicks at the page's 5%; trading tips: 105 at the site's 2%.
      assert.equal(leads.byKeyword["forex course"]?.leads, 7);
      assert.equal(leads.byKeyword["forex course"]?.page, "/course");
      assert.equal(leads.byKeyword["trading tips"]?.leads, 2.1);
      assert.equal(leads.perMonth, 9.1);
      // Experimental range: brackets 9.1 leads; no lead value or revenue, so no money.
      assert.ok(leads.worth && leads.worth.leadsLow < 9.1 && leads.worth.leadsHigh > 9.1);
      assert.equal(leads.worth?.low, null);

      const bodies: unknown[] = [];
      const f = (async (_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { dimensionFilter?: { andGroup?: unknown } };
        bodies.push(body);
        // The page: 20 leads before, 45 after. The whole site: 220 then 241, so the rest 200 → 196.
        return Response.json({
          rows: body.dimensionFilter?.andGroup
            ? [row(["r0"], [100, 50, 2, 0.2]), row(["r1"], [150, 90, 6, 0.3])]
            : [row(["r0"], [2000, 900, 220, 0.11]), row(["r1"], [2000, 950, 241, 0.1205])],
        });
      }) as typeof fetch;
      const { testQuality } = await import("./ctr.server");
      const quality = await testQuality(
        {
          user_id: userId,
          site_id: siteId,
          page_url: `https://${host}/course/`,
          started_on: "2026-10-01",
          measure_on: "2026-10-29",
        },
        f,
      );
      assert.equal(quality?.verdict, "better");
      assert.equal(quality?.after.sessions, 150);
      // Page leads 20 → 45 while the rest of the site went 200 → 196: a clear rise of about 25.
      assert.equal(quality?.leads?.verdict, "up");
      assert.equal(
        quality?.leads && "expected" in quality.leads ? quality.leads.expected : null,
        19.6,
      );
      const sent = bodies[0] as {
        dateRanges: Array<{ startDate: string; endDate: string }>;
        dimensionFilter: {
          andGroup: { expressions: Array<{ filter: { inListFilter?: { values: string[] } } }> };
        };
      };
      assert.deepEqual(
        sent.dateRanges.map((r) => [r.startDate, r.endDate]),
        [
          ["2026-09-03", "2026-09-30"],
          ["2026-10-02", "2026-10-29"],
        ],
      );
      assert.deepEqual(sent.dimensionFilter.andGroup.expressions[1]?.filter.inListFilter?.values, [
        "/course",
        "/course/",
      ]);
    } finally {
      delete process.env["GA4_PUBLIC"];
    }
  });
});
