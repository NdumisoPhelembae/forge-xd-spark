// Integration tests for SEO Intelligence accounts, sessions, meters and Google
// sign in. They need a MySQL or MariaDB database in the DB_* environment
// variables and are skipped without one.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");
process.env["GOOGLE_CLIENT_ID"] ??= "test-client-id";
process.env["GOOGLE_CLIENT_SECRET"] ??= "test-client-secret";

const accounts = await import("./accounts.server");
const crypto = await import("./crypto.server");
const database = await import("./db.server");
const usage = await import("./usage.server");
const routes = await import("./app-routes.server");
const plans = await import("../plans");
const reportsModule = await import("./reports.server");
const geoModule = await import("./geo.server");
const billing = await import("./billing.server");
const searchConsole = await import("./search-console.server");
const ctrModule = await import("./ctr.server");
const cannibalModule = await import("./cannibal.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("crypto", () => {
  it("encrypts and decrypts, and rejects tampering", () => {
    const sealed = crypto.encrypt("secret token");
    assert.notEqual(sealed, "secret token");
    assert.equal(crypto.decrypt(sealed), "secret token");
    const [iv, tag, data] = sealed.split(".");
    const flipped = `${iv}.${tag}.${data!.slice(0, -2)}AA`;
    assert.throws(() => crypto.decrypt(flipped));
  });
});

describe("plans", () => {
  it("matches the build guide", () => {
    assert.equal(plans.PLANS.free.limits.geoChecksPerMonth, 5);
    assert.equal(plans.PLANS.free.limits.livePullsPerMonth, 1);
    assert.equal(plans.PLANS.free.limits.ctrPerMonth, 2);
    assert.equal(plans.PLANS.free.limits.citationPerMonth, 1);
    // Crawl sizes, 8 December 2026: Free is a taste, Starter the real audit.
    assert.equal(plans.PLANS.free.limits.crawlPagesPerCrawl, 100);
    assert.equal(plans.PLANS.starter.limits.crawlPagesPerCrawl, 500);
    assert.equal(plans.PLANS.pro.limits.crawlPagesPerCrawl, 2000);
    assert.equal(plans.PLANS.agency.limits.crawlPagesPerCrawl, 5000);
    assert.equal(plans.PLANS.enterprise.limits.crawlPagesPerCrawl, 10000);
    assert.equal(plans.PLANS.starter.limits.citationPerMonth, 4);
    assert.equal(plans.PLANS.starter.limits.geoChecksPerMonth, 20);
    assert.equal(plans.PLANS.pro.limits.competitorKeywords, 50);
    assert.equal(plans.PLANS.agency.limits.sites, 10);
    // Plan revision, 5 December 2026.
    assert.equal(plans.PLANS.pro.monthlyUsd, 59);
    assert.equal(plans.PLANS.pro.yearlyUsd, 590);
    assert.equal(plans.PLANS.agency.monthlyUsd, 225);
    assert.equal(plans.PLANS.agency.yearlyUsd, 2250);
    assert.equal(plans.PLANS.agency.limits.competitorKeywords, 500);
    assert.equal(plans.ADDONS.sites.unit, 3);
    assert.equal(plans.ADDONS.keywords.unit, 250);
    assert.equal(plans.ADDONS.keywords.monthlyUsd, 25);
    assert.equal(plans.listeningSites("pro"), 1);
    assert.equal(plans.listeningSites("agency"), 5);
    assert.equal(plans.planFor("nonsense").id, "free");
  });
});

describe("accounts, sessions and meters", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("runs migrations once and reconnects cleanly", async () => {
    await database.db();
    await database.closeDatabase();
    await database.db();
    const status = await database.databaseStatus();
    assert.equal(status.connected, true);
  });

  it("creates a user once and updates the profile on later sign ins", async () => {
    const sub = `sub${unique()}`;
    const id = await accounts.upsertGoogleUser({
      sub,
      email: `a${sub}@example.com`,
      name: "First",
    });
    const again = await accounts.upsertGoogleUser({
      sub,
      email: `b${sub}@example.com`,
      name: "Second",
    });
    assert.equal(again, id);
    const token = await accounts.createSession(id, "test");
    const user = await accounts.userForSession(token);
    assert.equal(user?.email, `b${sub}@example.com`);
    assert.equal(user?.plan, "free");
    assert.equal(user?.searchConsoleConnected, false);
  });

  it("stores only a hash of the session token and ends sessions", async () => {
    const id = await accounts.upsertGoogleUser({ sub: `s${unique()}`, email: "s@example.com" });
    const token = await accounts.createSession(id);
    const stored = await database.first<{ id: string }>(
      "SELECT id FROM sessions WHERE user_id = ?",
      [id],
    );
    assert.notEqual(stored?.id, token);
    assert.equal(stored?.id, crypto.sha256(token));
    await accounts.deleteSession(token);
    assert.equal(await accounts.userForSession(token), null);
    assert.equal(await accounts.userForSession("not-a-real-token"), null);
  });

  it("ignores expired sessions", async () => {
    const id = await accounts.upsertGoogleUser({ sub: `e${unique()}`, email: "e@example.com" });
    const token = await accounts.createSession(id);
    await database.exec(
      "UPDATE sessions SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE id = ?",
      [crypto.sha256(token)],
    );
    assert.equal(await accounts.userForSession(token), null);
  });

  it("marks Search Console as connected and keeps tokens encrypted", async () => {
    const id = await accounts.upsertGoogleUser({ sub: `g${unique()}`, email: "g@example.com" });
    await accounts.saveGoogleConnection(id, {
      accessToken: "access-123",
      refreshToken: "refresh-456",
      scope: "openid email https://www.googleapis.com/auth/webmasters.readonly",
      expiresIn: 3600,
    });
    const row = await database.first<{ access_token_enc: string; refresh_token_enc: string }>(
      "SELECT access_token_enc, refresh_token_enc FROM google_connections WHERE user_id = ?",
      [id],
    );
    assert.ok(row && !row.access_token_enc.includes("access-123"));
    assert.equal(crypto.decrypt(row!.refresh_token_enc), "refresh-456");
    const user = await accounts.userForSession(await accounts.createSession(id));
    assert.equal(user?.searchConsoleConnected, true);
  });

  it("never lets parallel requests go over a limit", async () => {
    const id = await accounts.upsertGoogleUser({ sub: `u${unique()}`, email: "u@example.com" });
    const results = await Promise.all(
      Array.from({ length: 6 }, () => usage.consume(id, "geo_check", 2)),
    );
    assert.equal(results.filter((r) => r.allowed).length, 2);
    assert.equal(await usage.usageFor(id, "geo_check"), 2);
    const nextMonth = await usage.consume(id, "geo_check", 2, "2099-01");
    assert.equal(nextMonth.allowed, true);
  });

  it("limits by device across accounts", async () => {
    const fingerprint = usage.deviceFingerprint(`10.0.0.${unique().slice(-3)}`, `agent${unique()}`);
    const tries = [];
    for (let i = 0; i < 4; i++)
      tries.push(await usage.consumeForDevice(fingerprint, "geo_check", 2));
    assert.deepEqual(tries, [true, true, false, false]);
  });
});

describe("Google sign in routes", { skip: !hasDb }, () => {
  const realFetch = globalThis.fetch;
  const sub = `oauth${unique()}`;
  before(() => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        return Response.json({
          access_token: "at",
          expires_in: 3600,
          scope: "openid email profile",
        });
      }
      if (url.startsWith("https://openidconnect.googleapis.com/v1/userinfo")) {
        return Response.json({
          sub,
          email: `${sub}@example.com`,
          email_verified: true,
          name: "Test User",
        });
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as typeof fetch;
  });
  after(async () => {
    globalThis.fetch = realFetch;
    await database.closeDatabase();
  });

  const get = (path: string, cookie = "") =>
    routes.handleAppRoute(new Request(`https://forgexd.studio${path}`, { headers: { cookie } }));

  it("starts sign in with basic scopes only and a state cookie", async () => {
    const response = await get("/app/auth/google");
    assert.equal(response?.status, 302);
    const location = new URL(response!.headers.get("location")!);
    assert.equal(location.host, "accounts.google.com");
    assert.equal(location.searchParams.get("scope"), "openid email profile");
    assert.equal(
      location.searchParams.get("redirect_uri"),
      "https://forgexd.studio/app/auth/google/callback",
    );
    assert.match(response!.headers.get("set-cookie") ?? "", /fx_oauth_state=login\./);
  });

  it("rejects a callback whose state does not match", async () => {
    const response = await get(
      "/app/auth/google/callback?code=x&state=login.abc",
      "fx_oauth_state=login.xyz",
    );
    assert.equal(response?.headers.get("location"), "/app?error=state");
  });

  it("asks for Search Console only when connecting, and only when signed in", async () => {
    const anonymous = await get("/app/auth/google?connect=search-console");
    assert.equal(anonymous?.headers.get("location"), "/app?error=signin_required");
  });

  it("signs in, creates the user and sets a session cookie, then signs out", async () => {
    const start = await get("/app/auth/google");
    const state = new URL(start!.headers.get("location")!).searchParams.get("state")!;
    const callback = await get(
      `/app/auth/google/callback?code=abc&state=${state}`,
      `fx_oauth_state=${state}`,
    );
    assert.equal(callback?.headers.get("location"), "/app");
    const cookies = callback!.headers.getSetCookie();
    const session = cookies.find((c) => c.startsWith("fx_session="))!;
    assert.match(session, /HttpOnly; Secure; SameSite=Lax/);
    const token = session.split(";")[0]!.split("=")[1]!;
    const user = await accounts.userForSession(token);
    assert.equal(user?.email, `${sub}@example.com`);

    const signout = await routes.handleAppRoute(
      new Request("https://forgexd.studio/app/auth/signout", {
        method: "POST",
        headers: { cookie: `fx_session=${token}`, origin: "https://forgexd.studio" },
      }),
    );
    assert.match(signout!.headers.get("set-cookie") ?? "", /fx_session=; .*Max-Age=0/);
    assert.equal(await accounts.userForSession(token), null);
  });

  it("reports health without exposing secrets", async () => {
    const response = await get("/api/health");
    const body = (await response!.json()) as Record<string, unknown>;
    assert.equal(body["ok"], true);
    assert.equal(JSON.stringify(body).includes("test-client-secret"), false);
  });
});

describe("Visibility Gap reports", { skip: !hasDb }, () => {
  const r0 = reportsModule;
  after(async () => {
    await database.closeDatabase();
  });
  const row = (query: string) => ({ query, clicks: 5, impressions: 500, ctr: 0.01, position: 2.2 });

  it("stores an upload, keeps only the latest on Free, and switches the one site", async () => {
    const r = r0;
    const sub = unique();
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "R" });
    const first = await r.saveGapReport(userId, "free", {
      siteUrl: "https://www.Example-Shop.com/blog",
      settings: { brandTerms: "Example Shop", cpc: 1.5, months: 3 },
      rows: [row("shoes"), row("example shop login"), { query: "bad", ctr: 9 }],
    });
    const latest = await r.latestGapReport(userId);
    assert.equal(latest?.id, first);
    assert.equal(latest?.site.url, "example-shop.com");
    assert.equal(latest?.rows.length, 2);
    assert.deepEqual(latest?.settings.brandTerms, ["Example Shop"]);
    assert.equal(latest?.settings.cpc, 1.5);

    const second = await r.saveGapReport(userId, "free", {
      siteUrl: "example-shop.com",
      settings: {},
      rows: [row("boots")],
    });
    const count = await database.first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM reports WHERE user_id = ?",
      [userId],
    );
    assert.equal(Number(count?.n), 1);
    assert.equal((await r.latestGapReport(userId))?.id, second);

    await r.saveGapReport(userId, "free", { siteUrl: "other.org", settings: {}, rows: [row("x")] });
    const sites = await database.rows<{ url: string }>("SELECT url FROM sites WHERE user_id = ?", [
      userId,
    ]);
    assert.deepEqual(
      sites.map((s) => s.url),
      ["other.org"],
    );

    await r.updateGapSettings(userId, { brandTerms: "Other", cpc: 3, months: 6 });
    const updated = await r.latestGapReport(userId);
    assert.equal(updated?.settings.cpc, 3);
    assert.equal(updated?.settings.months, 6);

    await assert.rejects(
      r.saveGapReport(userId, "free", { siteUrl: "not a site", settings: {}, rows: [row("x")] }),
      r.ReportError,
    );
  });

  it("enforces the site limit on multi site plans", async () => {
    const r = r0;
    const sub = unique();
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "P" });
    for (const site of ["a.com", "b.com", "c.com"]) {
      await r.saveGapReport(userId, "pro", { siteUrl: site, settings: {}, rows: [row("x")] });
    }
    await assert.rejects(
      r.saveGapReport(userId, "pro", { siteUrl: "d.com", settings: {}, rows: [row("x")] }),
      /3 sites/,
    );
  });

  it("keeps each site's reports apart and follows the active site", async () => {
    const r = r0;
    const sites = await import("./sites.server");
    const sub = unique();
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "M" });
    await r.saveGapReport(userId, "pro", { siteUrl: "one.com", settings: {}, rows: [row("a")] });
    await r.saveGapReport(userId, "pro", { siteUrl: "two.com", settings: {}, rows: [row("b")] });
    assert.equal((await r.latestGapReport(userId))?.site.url, "two.com", "upload makes it active");

    const list = await sites.listSites(userId);
    assert.deepEqual(
      list.map((s) => s.url),
      ["one.com", "two.com"],
    );
    await sites.setActiveSite(userId, list[0]!.id);
    const one = await r.latestGapReport(userId);
    assert.equal(one?.site.url, "one.com");
    assert.equal(one?.rows[0]?.query, "a");
    assert.equal((await r.gapHistory(userId)).length, 1);

    const added = await sites.addSite(userId, "pro", "https://Three.com/");
    assert.equal(await sites.activeSiteId(userId), added);
    assert.equal(await r.latestGapReport(userId), null, "a new site starts empty");
    await assert.rejects(sites.addSite(userId, "pro", "four.com"), /3 sites/);
    assert.equal(
      await sites.addSite(userId, "pro", "two.com"),
      list[1]!.id,
      "existing site reused",
    );

    const other = await accounts.upsertGoogleUser({
      sub: unique(),
      email: `${unique()}@example.com`,
      name: "O",
    });
    await assert.rejects(sites.setActiveSite(other, list[0]!.id), sites.SiteError);
    await assert.rejects(sites.removeSite(other, list[0]!.id), sites.SiteError);

    await sites.removeSite(userId, list[1]!.id);
    const left = await database.first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM reports WHERE site_id = ?",
      [list[1]!.id],
    );
    assert.equal(Number(left?.n), 0, "its reports go with it");
    assert.equal(await sites.activeSiteId(userId), list[0]!.id, "falls back to the first site");
  });
});

describe("GEO page checks", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("stops at the monthly limit before fetching, and keeps the latest result on Free", async () => {
    const sub = unique();
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "G" });
    const user = { id: userId, plan: "free" as const };
    const fingerprint = `fp${sub}`;

    const bad = await geoModule.startGeoCheck(user, "ftp://example.com", fingerprint);
    assert.equal(bad.ok, false);
    assert.equal(bad.usage.used, 0);

    for (let i = 0; i < 5; i += 1) await usage.consume(userId, "geo_check", 5);
    const blocked = await geoModule.startGeoCheck(user, "https://example.com/", fingerprint);
    assert.equal(blocked.ok, false);
    assert.equal(!blocked.ok && blocked.limitReached, true);
    assert.deepEqual(blocked.usage, { used: 5, limit: 5 });

    for (let i = 0; i < 5; i += 1) await usage.refund(userId, "geo_check");
    assert.equal(await usage.usageFor(userId, "geo_check"), 0);

    const result = {
      url: "ignored",
      title: "Page",
      score: 50,
      rating: "developing",
      words: 300,
      groups: [{ id: "level1", label: "AI Identity and Clarity", checks: [] }],
    };
    for (const url of ["https://a.com/1", "https://a.com/2"]) {
      const row = await database.exec("INSERT INTO geo_checks (user_id, url) VALUES (?, ?)", [
        userId,
        url,
      ]);
      assert.equal(await geoModule.saveGeoResult(user, Number(row.insertId), result), true);
      assert.equal(await geoModule.saveGeoResult(user, Number(row.insertId), result), false);
    }
    const latest = await geoModule.latestGeoCheck(userId);
    assert.equal(latest?.result.url, "https://a.com/2");
    const count = await database.first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM geo_checks WHERE user_id = ?",
      [userId],
    );
    assert.equal(Number(count?.n), 1);
  });
});

describe("billing helpers", () => {
  it("form encodes nested Stripe parameters", () => {
    assert.equal(
      billing.formEncode({ a: 1, line_items: [{ price: "p_1", quantity: 1 }], m: { k: "v w" } }),
      "a=1&line_items%5B0%5D%5Bprice%5D=p_1&line_items%5B0%5D%5Bquantity%5D=1&m%5Bk%5D=v%20w",
    );
  });
  it("round trips plan lookup keys and reflects the price", () => {
    const key = billing.lookupKey("pro", "year");
    assert.equal(key, "seo_intelligence_pro_year_usd_590");
    // A subscriber on the old price is still recognised as Pro.
    assert.deepEqual(billing.planFromLookupKey("seo_intelligence_pro_year_usd_490"), {
      plan: "pro",
      interval: "year",
    });
    assert.deepEqual(billing.planFromLookupKey(key), { plan: "pro", interval: "year" });
    assert.equal(billing.planFromLookupKey("something_else"), null);
  });
  it("upgrades now and downgrades at renewal", () => {
    const t = billing.changeTiming;
    assert.equal(
      t({ plan: "starter", interval: "month" }, { plan: "pro", interval: "month" }),
      "now",
    );
    assert.equal(
      t({ plan: "agency", interval: "month" }, { plan: "pro", interval: "month" }),
      "renewal",
    );
    assert.equal(t({ plan: "pro", interval: "month" }, { plan: "pro", interval: "year" }), "now");
    assert.equal(
      t({ plan: "pro", interval: "year" }, { plan: "pro", interval: "month" }),
      "renewal",
    );
    assert.equal(
      t({ plan: "pro", interval: "year" }, { plan: "agency", interval: "month" }),
      "now",
    );
  });
  it("verifies Stripe signatures and rejects old or forged ones", async () => {
    const { createHmac } = await import("node:crypto");
    const secret = "whsec_test";
    const payload = '{"id":"evt_1"}';
    const t = Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
    assert.equal(billing.verifySignature(payload, `t=${t},v1=${sig}`, secret), true);
    assert.equal(billing.verifySignature(payload + " ", `t=${t},v1=${sig}`, secret), false);
    assert.equal(billing.verifySignature(payload, `t=${t - 600},v1=${sig}`, secret), false);
    assert.equal(billing.verifySignature(payload, null, secret), false);
  });
});

describe("subscriptions", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("sets the plan from a subscription, and drops to Free when it is deleted", async () => {
    const { createHmac } = await import("node:crypto");
    const sub = unique();
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "S" });
    const subscription = (status: string) => ({
      id: `sub_${sub}`,
      customer: `cus_${sub}`,
      status,
      cancel_at_period_end: false,
      current_period_end: 1_800_000_000,
      metadata: { user_id: String(userId) },
      items: { data: [{ price: { lookup_key: billing.lookupKey("starter", "month") } }] },
    });
    await billing.applySubscription(subscription("active"));
    assert.equal(
      (await accounts.userForSession(await accounts.createSession(userId)))?.plan,
      "starter",
    );
    const info = await billing.subscriptionFor(userId);
    assert.equal(info?.plan, "starter");
    assert.equal(info?.interval, "month");

    // A waiting downgrade survives updates while Stripe still has the schedule.
    await database.exec(
      "UPDATE subscriptions SET scheduled_plan = 'starter', scheduled_interval = 'year' WHERE user_id = ?",
      [userId],
    );
    await billing.applySubscription({ ...subscription("active"), schedule: "sub_sched_1" });
    assert.equal((await billing.subscriptionFor(userId))?.scheduled?.plan, "starter");
    await billing.applySubscription(subscription("active"));
    assert.equal((await billing.subscriptionFor(userId))?.scheduled, null);

    await billing.applySubscription(subscription("past_due"));
    assert.equal(
      (await accounts.userForSession(await accounts.createSession(userId)))?.plan,
      "starter",
    );

    process.env["STRIPE_WEBHOOK_SECRET"] = "whsec_test";
    const event = JSON.stringify({
      id: `evt_${sub}`,
      type: "customer.subscription.deleted",
      data: { object: subscription("canceled") },
    });
    const t = Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", "whsec_test").update(`${t}.${event}`).digest("hex");
    assert.equal(await billing.handleWebhook(event, `t=${t},v1=${sig}`), 200);
    assert.equal(await billing.handleWebhook(event, `t=${t},v1=${sig}`), 200);
    assert.equal(await billing.handleWebhook(event, `t=${t},v1=bad`), 400);
    assert.equal(
      (await accounts.userForSession(await accounts.createSession(userId)))?.plan,
      "free",
    );
    assert.equal((await billing.subscriptionFor(userId))?.status, "canceled");
  });
});

describe("live Search Console", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("uses a 90 day window that ends 2 days ago", () => {
    assert.deepEqual(searchConsole.reportWindow(new Date("2026-11-29T10:00:00Z")), {
      startDate: "2026-08-30",
      endDate: "2026-11-27",
    });
  });

  it("refreshes tokens, lists properties, pulls rows and saves a live report", async () => {
    const sub = unique();
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "L" });
    await accounts.saveGoogleConnection(userId, {
      accessToken: "old-token",
      refreshToken: "refresh-1",
      scope: "openid https://www.googleapis.com/auth/webmasters.readonly",
      expiresIn: 0,
    });
    const calls: string[] = [];
    const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("oauth2.googleapis.com/token")) {
        assert.match(String(init?.body), /grant_type=refresh_token/);
        return json({ access_token: "new-token", expires_in: 3600 });
      }
      assert.equal((init?.headers as Record<string, string>)["authorization"], "Bearer new-token");
      if (url.endsWith("/sites")) {
        return json({
          siteEntry: [
            { siteUrl: "https://www.example.org/", permissionLevel: "siteOwner" },
            { siteUrl: "sc-domain:example.org", permissionLevel: "siteFullUser" },
            { siteUrl: "https://other.org/", permissionLevel: "siteUnverifiedUser" },
          ],
        });
      }
      if (url.includes("/searchAnalytics/query")) {
        const body = JSON.parse(String(init?.body));
        assert.deepEqual(body.dimensions, ["query"]);
        return json({
          rows: [
            { keys: ["seo audit"], clicks: 20, impressions: 1000, ctr: 0.02, position: 2.4 },
            { keys: ["example org"], clicks: 300, impressions: 900, ctr: 0.33, position: 1.1 },
            { keys: ["far away"], clicks: 0, impressions: 50, ctr: 0, position: 18 },
          ],
        });
      }
      throw new Error(`unexpected ${url}`);
    }) as typeof fetch;

    const properties = await searchConsole.listProperties(userId, fetcher);
    assert.deepEqual(
      properties.map((p) => p.siteUrl),
      ["sc-domain:example.org", "https://www.example.org/"],
    );
    // The token was refreshed once and reused.
    assert.equal(calls.filter((c) => c.includes("/token")).length, 1);

    await searchConsole.chooseProperty(userId, "starter", "sc-domain:example.org", fetcher);
    const report = await reportsModule.latestGapReport(userId);
    assert.equal(report?.source, "search_console");
    assert.equal(report?.site.url, "example.org");
    assert.equal(report?.rows.length, 2);
    assert.equal(report?.settings.months, 3);
    assert.equal(report?.settings.totalQueries, 3);
    await reportsModule.updateGapSettings(userId, { brandTerms: "Example", cpc: 2, months: 3 });
    assert.equal((await reportsModule.latestGapReport(userId))?.settings.totalQueries, 3);
    assert.ok(await searchConsole.lastLiveRefresh(userId));
    assert.equal(
      (await searchConsole.dueForRefresh(500)).some((d) => d.id === userId),
      false,
    );
    // A property with nothing to measure yet waits a day, not an hour (8 December 2026).
    await database.exec(
      "UPDATE reports SET created_at = UTC_TIMESTAMP() - INTERVAL 60 DAY WHERE user_id = ?",
      [userId],
    );
    assert.equal(
      (await searchConsole.dueForRefresh(1_000_000)).some((d) => d.id === userId),
      true,
    );
    await searchConsole.markNothingToMeasure(Number(report!.site.id));
    assert.equal(
      (await searchConsole.dueForRefresh(1_000_000)).some((d) => d.id === userId),
      false,
    );
    await database.exec("UPDATE sites SET gsc_empty_at = NULL WHERE id = ?", [report!.site.id]);
    await database.exec("UPDATE reports SET created_at = UTC_TIMESTAMP() WHERE user_id = ?", [
      userId,
    ]);

    await assert.rejects(
      searchConsole.chooseProperty(userId, "starter", "https://other.org/", fetcher),
      searchConsole.GscError,
    );
    // Free: one live pull a month; a failed pull gives it back.
    const giveBack = await searchConsole.takeLivePull(userId, "free");
    assert.equal(await searchConsole.livePullsLeft(userId, "free"), 0);
    await assert.rejects(
      searchConsole.takeLivePull(userId, "free"),
      /1 live Search Console update a month/,
    );
    await giveBack();
    assert.equal(await searchConsole.livePullsLeft(userId, "free"), 1);
    assert.equal(await searchConsole.livePullsLeft(userId, "starter"), null);
  });

  it("drops the connection when Google says access was removed", async () => {
    const sub = unique();
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "R" });
    await accounts.saveGoogleConnection(userId, {
      accessToken: "old",
      refreshToken: "dead",
      scope: "x",
      expiresIn: 0,
    });
    const fetcher = (async () => json({ error: "invalid_grant" }, 400)) as typeof fetch;
    await assert.rejects(searchConsole.accessTokenFor(userId, fetcher), (error: unknown) => {
      return error instanceof searchConsole.GscError && error.code === "reconnect";
    });
    assert.equal(await searchConsole.isConnected(userId), false);
  });
});

describe("CTR Optimization log", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

  it("reads title and meta from HTML", () => {
    const html =
      '<html><head><title> Lot Size &amp; Risk | GT </title><meta content="It&#39;s simple" name="description"></head></html>';
    assert.equal(ctrModule.titleFromHtml(html), "Lot Size & Risk | GT");
    assert.equal(ctrModule.metaFromHtml(html), "It's simple");
  });

  it("logs a rule-checked rewrite with a baseline, then measures it after 28 days", async () => {
    const sub = unique();
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "C" });
    await accounts.saveGoogleConnection(userId, {
      accessToken: "token",
      refreshToken: "refresh",
      scope: "x",
      expiresIn: 3600,
    });
    const site = await database.exec(
      "INSERT INTO sites (user_id, url, gsc_property) VALUES (?, 'example.invalid', 'sc-domain:example.invalid')",
      [userId],
    );
    assert.ok(site.insertId);
    let phase: "before" | "after" = "before";
    const bodies: Array<Record<string, unknown>> = [];
    const fetcher = (async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      bodies.push(body);
      if (Array.isArray(body["dimensions"])) {
        return json({
          rows: [
            {
              keys: ["https://example.invalid/lot-size/"],
              clicks: 40,
              impressions: 2000,
              ctr: 0.02,
              position: 2.2,
            },
          ],
        });
      }
      return json({
        rows: [
          phase === "before"
            ? { clicks: 15, impressions: 700, ctr: 0.021, position: 2.2 }
            : { clicks: 120, impressions: 720, ctr: 0.167, position: 2.1 },
        ],
      });
    }) as typeof fetch;

    const start = await ctrModule.prepareRewrite(
      userId,
      "starter",
      "lot size calculator",
      null,
      fetcher,
    );
    assert.equal(start.pageUrl, "https://example.invalid/lot-size/");
    assert.equal(start.pageRead, false);
    assert.equal(start.expectedCtr, 0.15);
    assert.equal(start.attempt, 1);

    const input = {
      keyword: "lot size calculator",
      pageUrl: start.pageUrl,
      oldTitle: "Lot Size Calculator | GhostTraders",
      oldMeta: "Calculate lot sizes.",
      newTitle: "Lot Size Calculator: Find Your Exact Position Size (2026)",
      newMeta:
        "Use this free lot size calculator to work out your position size from account balance, risk and stop loss in seconds, for forex pairs and gold. Try it now.",
    };
    await assert.rejects(
      ctrModule.startTest(userId, "starter", { ...input, newTitle: "Too short" }, fetcher),
      /do not pass every check/,
    );
    const id = await ctrModule.startTest(userId, "starter", input, fetcher);
    await assert.rejects(
      ctrModule.startTest(userId, "starter", input, fetcher),
      /already being tested/,
    );

    let [test] = await ctrModule.listTests(userId);
    assert.equal(test?.status, "testing");
    assert.equal(test?.before?.ctr, 0.021);

    // Pretend 28 days and the data lag have passed.
    await database.exec(
      "UPDATE ctr_tests SET started_on = UTC_DATE() - INTERVAL 31 DAY, measure_on = UTC_DATE() - INTERVAL 3 DAY WHERE id = ?",
      [id],
    );
    phase = "after";
    assert.equal(await ctrModule.measureDue(userId, 5, fetcher), 1);
    [test] = await ctrModule.listTests(userId);
    assert.equal(test?.status, "on_track");
    assert.equal(test?.after?.clicks, 120);
    const measured = bodies.at(-1) as { startDate: string; endDate: string };
    assert.ok(measured.startDate < measured.endDate);

    // Free: 2 rewrites a month.
    for (const page of ["one", "two"]) {
      await ctrModule.startTest(
        userId,
        "free",
        { ...input, pageUrl: `${start.pageUrl}${page}` },
        fetcher,
      );
    }
    await assert.rejects(
      ctrModule.startTest(userId, "free", { ...input, pageUrl: `${start.pageUrl}three` }, fetcher),
      /2 CTR Optimization rewrites a month/,
    );
  });
});

describe("cannibalisation finder", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("pages through Search Console, stores the latest result and respects the plan", async () => {
    const sub = unique();
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "K" });
    await accounts.saveGoogleConnection(userId, {
      accessToken: "token",
      refreshToken: "refresh",
      scope: "x",
      expiresIn: 3600,
    });
    await database.exec(
      "INSERT INTO sites (user_id, url, gsc_property) VALUES (?, 'gt.invalid', 'sc-domain:gt.invalid')",
      [userId],
    );
    const starts: number[] = [];
    const fetcher = (async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { startRow: number; dimensions: string[] };
      if (body.dimensions[0] === "date") {
        // Google swaps the first page every day: clear proof the two pages compete.
        return new Response(
          JSON.stringify({
            rows: [1, 2, 3, 4].map((d) => ({
              keys: [`2026-11-0${d}`, "lot size", `https://gt.invalid/${d % 2 ? "a" : "b"}/`],
              position: 3,
            })),
          }),
        );
      }
      assert.deepEqual(body.dimensions, ["query", "page"]);
      starts.push(body.startRow);
      return new Response(
        JSON.stringify({
          rows: [
            {
              keys: ["lot size", "https://gt.invalid/a/"],
              clicks: 50,
              impressions: 900,
              position: 3,
            },
            {
              keys: ["lot size", "https://gt.invalid/b/"],
              clicks: 5,
              impressions: 500,
              position: 7,
            },
          ],
        }),
      );
    }) as typeof fetch;

    await assert.rejects(cannibalModule.runCannibalisation(userId, "free", fetcher), /Starter/);
    await cannibalModule.runCannibalisation(userId, "starter", fetcher);
    await cannibalModule.runCannibalisation(userId, "starter", fetcher);
    assert.deepEqual(starts, [0, 0]);
    const latest = await cannibalModule.latestCannibalisation(userId);
    assert.equal(latest?.siteUrl, "gt.invalid");
    assert.equal(latest?.groups.length, 1);
    assert.equal(latest?.groups[0]?.pages[0]?.main, true);
    assert.equal(latest?.groups[0]?.swaps, 3);
    assert.equal(latest?.groups[0]?.verdict, "competing");
    assert.equal(latest?.competing, 1);
    const count = await database.first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM reports WHERE user_id = ? AND kind = 'cannibalisation'",
      [userId],
    );
    assert.equal(Number(count?.n), 1);
  });

  it("leaves pages with different intents alone, using stored Google results", async () => {
    const sub = unique();
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "O" });
    await accounts.saveGoogleConnection(userId, {
      accessToken: "token",
      refreshToken: "refresh",
      scope: "x",
      expiresIn: 3600,
    });
    await database.exec(
      "INSERT INTO sites (user_id, url, gsc_property, cpc_location) VALUES (?, 'ob.invalid', 'sc-domain:ob.invalid', 2710)",
      [userId],
    );
    const stamp = unique();
    const a = `what is an order block ${stamp}`;
    const b = `how to trade order blocks ${stamp}`;
    const shared = (i: number) => ({
      rank: i + 1,
      domain: `s${i}.com`,
      url: `https://s${i}.com/`,
      title: "",
    });
    const own = (p: string, i: number) => ({
      rank: i + 1,
      domain: `${p}${i}.com`,
      url: `https://${p}${i}.com/`,
      title: "",
    });
    for (const [k, p] of [
      [a, "x"],
      [b, "y"],
    ] as const) {
      const items = Array.from({ length: 10 }, (_, i) => (i < 2 ? shared(i) : own(p, i)));
      await database.exec(
        "INSERT INTO dfs_serp (keyword, location, device, items, info, fetched_at) VALUES (?, 2710, 'mobile', ?, '{\"depth\":40}', UTC_TIMESTAMP())",
        [k, JSON.stringify(items)],
      );
    }
    const fetcher = (async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { dimensions: string[] };
      if (body.dimensions[0] === "date") return new Response(JSON.stringify({ rows: [] }));
      return new Response(
        JSON.stringify({
          rows: [
            {
              keys: ["order block", "https://ob.invalid/what/"],
              clicks: 20,
              impressions: 600,
              position: 4,
            },
            {
              keys: ["order block", "https://ob.invalid/how/"],
              clicks: 10,
              impressions: 400,
              position: 6,
            },
            { keys: [a, "https://ob.invalid/what/"], clicks: 40, impressions: 300, position: 2 },
            { keys: [b, "https://ob.invalid/how/"], clicks: 30, impressions: 250, position: 3 },
          ],
        }),
      );
    }) as typeof fetch;
    await cannibalModule.runCannibalisation(userId, "pro", fetcher);
    const latest = await cannibalModule.latestCannibalisation(userId);
    const group = latest?.groups.find((g) => g.query === "order block");
    assert.equal(group?.verdict, "different");
    assert.equal(group?.overlap, 2);
    assert.equal(latest?.competing, 0);
    assert.equal(latest?.country, true);
  });
});

describe("report history", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("lists past reports with their numbers and only opens your own", async () => {
    const make = async () => {
      const sub = unique();
      return accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "H" });
    };
    const userId = await make();
    const other = await make();
    const row = (impressions: number) => ({
      query: "seo audit tool",
      clicks: 10,
      impressions,
      ctr: 0.01,
      position: 2.2,
    });
    const first = await reportsModule.saveGapReport(userId, "starter", {
      siteUrl: "history.org",
      settings: { months: 3 },
      rows: [row(3000)],
    });
    await database.exec(
      "UPDATE reports SET created_at = created_at - INTERVAL 7 DAY WHERE id = ?",
      [first],
    );
    const second = await reportsModule.saveGapReport(userId, "starter", {
      siteUrl: "history.org",
      settings: { months: 3 },
      rows: [row(1500)],
    });
    const history = await reportsModule.gapHistory(userId);
    assert.deepEqual(
      history.map((h) => h.id),
      [second, first],
    );
    assert.equal(history[1]!.missedClicksPerMonth, 140); // (0.15 - 0.01) × 3000 / 3
    assert.equal(history[0]!.missedClicksPerMonth, 70);
    assert.equal((await reportsModule.gapReportById(userId, first))?.id, first);
    assert.equal(await reportsModule.gapReportById(other, first), null);
    // A client of this account only sees reports for the sites shared with them.
    const siteOfReport = (await reportsModule.gapReportById(userId, first))!.site.id;
    const context = await import("./request-context.server");
    const asClient = (allowedSites: number[]) =>
      context.runWithRequest(new Request("https://forgexd.studio/", { method: "POST" }), () => {
        context.requestContext()!.actor = {
          ownerId: userId,
          personId: other,
          role: "client",
          memberId: 1,
          allowedSites,
        };
        return reportsModule.gapReportById(userId, first);
      });
    assert.equal(await asClient([siteOfReport + 100000]), null);
    assert.equal((await asClient([siteOfReport]))?.id, first);
  });
});

describe("test mode billing lock", () => {
  it("lets only the owner buy on test keys, and everyone on live keys", () => {
    const before = {
      key: process.env["STRIPE_SECRET_KEY"],
      list: process.env["BILLING_TEST_EMAILS"],
    };
    process.env["STRIPE_SECRET_KEY"] = "sk_test_x";
    delete process.env["BILLING_TEST_EMAILS"];
    assert.equal(billing.canPurchase("Maphangandumiso@gmail.com"), true);
    assert.equal(billing.canPurchase("stranger@example.com"), false);
    process.env["BILLING_TEST_EMAILS"] = "tester@example.com";
    assert.equal(billing.canPurchase("tester@example.com"), true);
    assert.equal(billing.canPurchase("maphangandumiso@gmail.com"), false);
    process.env["STRIPE_SECRET_KEY"] = "sk_live_x";
    assert.equal(billing.canPurchase("stranger@example.com"), true);
    if (before.key === undefined) delete process.env["STRIPE_SECRET_KEY"];
    else process.env["STRIPE_SECRET_KEY"] = before.key;
    if (before.list === undefined) delete process.env["BILLING_TEST_EMAILS"];
    else process.env["BILLING_TEST_EMAILS"] = before.list;
  });
});

describe("switching Stripe to live keys", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("drops test subscriptions and test customers, and keeps live ones", async () => {
    const make = async () => {
      const sub = unique();
      return accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "M" });
    };
    const tester = await make();
    const payer = await make();
    const lookup = billing.lookupKey("agency", "month");
    const subscription = (userId: number, livemode: boolean) => ({
      id: `sub_${userId}`,
      customer: `cus_${userId}`,
      status: "active",
      livemode,
      metadata: { user_id: String(userId) },
      items: { data: [{ price: { lookup_key: lookup } }] },
    });
    await database.exec("UPDATE users SET stripe_customer_id = 'cus_test' WHERE id = ?", [tester]);
    await database.exec(
      "UPDATE users SET stripe_customer_id = 'cus_live', stripe_customer_livemode = 1 WHERE id = ?",
      [payer],
    );
    await billing.applySubscription(subscription(tester, false));
    await billing.applySubscription(subscription(payer, true));

    const key = process.env["STRIPE_SECRET_KEY"];
    process.env["STRIPE_SECRET_KEY"] = "sk_test_x";
    await billing.clearTestBilling();
    assert.ok(await billing.subscriptionFor(tester), "nothing changes on test keys");

    process.env["STRIPE_SECRET_KEY"] = "sk_live_x";
    await billing.clearTestBilling();
    const plan = async (id: number) =>
      (await database.first<{ plan: string; c: string | null }>(
        "SELECT plan, stripe_customer_id AS c FROM users WHERE id = ?",
        [id],
      ))!;
    assert.deepEqual(await plan(tester), { plan: "free", c: null });
    assert.equal(await billing.subscriptionFor(tester), null);
    assert.deepEqual(await plan(payer), { plan: "agency", c: "cus_live" });
    assert.equal((await billing.subscriptionFor(payer))?.plan, "agency");
    if (key === undefined) delete process.env["STRIPE_SECRET_KEY"];
    else process.env["STRIPE_SECRET_KEY"] = key;
  });
});

describe("Citation Readiness", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("only reads pages from the site, and scores and stores per site", async () => {
    const citation = await import("./citation.server");
    const sites = await import("./sites.server");
    const { emptyAnswers } = await import("../citation");
    assert.deepEqual(
      citation.pagesToRead("forgexd.studio", [
        "www.forgexd.studio/blog/a#top",
        "https://forgexd.studio/blog/a",
      ]),
      [
        { url: "https://forgexd.studio/", kind: "home" },
        { url: "https://www.forgexd.studio/blog/a", kind: "article" },
        { url: "https://forgexd.studio/blog/a", kind: "article" },
      ],
    );
    assert.throws(() => citation.pagesToRead("forgexd.studio", ["evil.com/x"]), /not part of/);
    assert.throws(() => citation.pagesToRead("forgexd.studio", []), /at least one article/);
    assert.throws(() => citation.pagesToRead("forgexd.studio", ["forgexd.studio/"]), /homepage/);

    const sub = unique();
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "C" });
    await assert.rejects(
      citation.startCitation({ id: userId, plan: "starter" }, ["a.com/x"]),
      /Add a site first/,
    );
    const siteA = await sites.addSite(userId, "pro", "a.com");
    const pending = await database.exec(
      "INSERT INTO citation_assessments (user_id, site_id) VALUES (?, ?)",
      [userId, siteA],
    );
    const scan = (kind: "home" | "article") => ({
      url: `https://a.com/${kind}`,
      kind,
      title: kind,
      claims: "strong",
      structure: ["strong", "strong", "strong", "strong"],
    });
    const saved = await citation.saveCitation(
      { id: userId, plan: "pro" },
      Number(pending.insertId),
      {
        pages: [scan("home"), scan("article")],
        home: {
          h1: "A",
          opening: "",
          descriptions: [{ source: "Homepage meta description", text: "Plumbing in Nelspruit" }],
        },
        answers: { ...emptyAnswers(), parsability: "strong", proof: "weak", score: 100 },
      },
    );
    assert.ok(
      saved.result.score > 0 && saved.result.score < 100,
      "score is worked out on the server",
    );
    await assert.rejects(
      citation.saveCitation({ id: userId, plan: "pro" }, Number(pending.insertId), {
        pages: [scan("home")],
        home: {},
        answers: {},
      }),
      /already saved/,
    );
    assert.equal((await citation.latestCitation(userId))?.id, Number(pending.insertId));
    await sites.addSite(userId, "pro", "b.com");
    assert.equal(await citation.latestCitation(userId), null, "each site has its own assessment");
    assert.equal((await citation.latestCitation(userId, siteA))?.answers.proof, "weak");
  });
});

describe("gap tracker and content calendar", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("reads sitemap indexes and skips image sitemaps", async () => {
    const gaps = await import("./gaps.server");
    const served: Record<string, string> = {
      "https://a.com/sitemap.xml": `<sitemapindex><sitemap><loc>https://a.com/post-sitemap.xml</loc></sitemap><sitemap><loc>https://a.com/image-sitemap.xml</loc></sitemap></sitemapindex>`,
      "https://a.com/post-sitemap.xml": `<urlset><url><loc>https://a.com/forex-tax-south-africa/</loc></url></urlset>`,
    };
    const asked: string[] = [];
    const fake = (async (url: string) => {
      asked.push(url);
      return served[url]
        ? { ok: true, html: served[url], url, redirects: [], ogImage: undefined }
        : { ok: false, error: "404" };
    }) as unknown as typeof import("../page-fetch.server").fetchPublicPage;
    const read = await gaps.readSitemaps("a.com", fake);
    assert.deepEqual(read.pages, ["https://a.com/forex-tax-south-africa/"]);
    assert.ok(!asked.some((u) => u.includes("image")));
    assert.ok(!asked.includes("https://a.com/wp-sitemap.xml"), "stops at the first sitemap found");
  });

  it("logs, checks coverage, shortlists into the calendar and keeps sites apart", async () => {
    const gaps = await import("./gaps.server");
    const sites = await import("./sites.server");
    const sub = unique();
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "G" });
    const pro = { id: userId, plan: "pro" as const };
    await assert.rejects(gaps.listLog({ id: userId, plan: "starter" }), /Pro and above/);
    const siteA = await sites.addSite(userId, "pro", "a.com");
    await database.exec(
      "INSERT INTO site_inventory (site_id, pages, note, fetched_at) VALUES (?, ?, 'x', UTC_TIMESTAMP())",
      [siteA, JSON.stringify(["https://a.com/forex-trading-tax-south-africa/"])],
    );
    const covered = await gaps.addLog(pro, {
      topic: "Forex trading tax in South Africa",
      type: "Gap",
      volume: 5,
      pain: 4,
      coverage: 3,
    });
    assert.deepEqual(covered.coveredBy, ["https://a.com/forex-trading-tax-south-africa/"]);
    const fresh = await gaps.addLog(pro, {
      topic: "How much money to start trading",
      type: "Gap",
      angle: "Beginners, honest minimum",
      volume: 4,
      pain: 4,
      coverage: 4,
    });
    assert.deepEqual(fresh.coveredBy, []);
    await gaps.addLog(pro, {
      topic: "Competitor launched a course",
      type: "Competitor",
      volume: 5,
    });
    const log = await gaps.listLog(pro);
    assert.equal(log.length, 3);
    assert.equal(log.find((e) => e.type === "Competitor")?.volume, null);

    await gaps.addCalendar(pro, { headline: "How much do you need", logId: fresh.id, gapScore: 3 });
    const [item] = await gaps.listCalendar(pro);
    assert.equal(item?.gapScore, 12, "the gap's own score is used");
    assert.equal(item?.angle, "Beginners, honest minimum");
    assert.equal((await gaps.listLog(pro)).find((e) => e.id === fresh.id)?.calendarId, item?.id);
    await gaps.updateCalendar(pro, item!.id, { ...item, status: "Published", url: "a.com/start" });
    assert.equal((await gaps.listCalendar(pro))[0]?.url, "https://a.com/start");

    const other = {
      id: await accounts.upsertGoogleUser({
        sub: unique(),
        email: `${unique()}@example.com`,
        name: "X",
      }),
      plan: "pro" as const,
    };
    await sites.addSite(other.id, "pro", "z.com");
    await assert.rejects(gaps.updateCalendar(other, item!.id, item), /not found/);
    await gaps.deleteLog(other, fresh.id);
    assert.equal((await gaps.listLog(pro)).length, 3, "another user cannot delete");

    await sites.addSite(userId, "pro", "b.com");
    assert.equal((await gaps.listLog(pro)).length, 0, "each site has its own log");
    await sites.setActiveSite(userId, siteA);
    await gaps.deleteLog(pro, fresh.id);
    assert.equal((await gaps.listCalendar(pro))[0]?.gapScore, 12, "the calendar item stays");
  });
});

describe("site audit", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("crawls in the background, follows the SOP checks and keeps to the monthly limit", async () => {
    const audit = await import("./site-audit.server");
    const sites = await import("./sites.server");
    delete process.env["GOOGLE_API_KEY"];
    const html = (title: string, meta: string, links: string[]) =>
      `<html><head><title>${title}</title>${meta ? `<meta name="description" content="${meta}">` : ""}</head><body>${links.map((l) => `<a href="${l}">x</a>`).join("")}</body></html>`;
    const good = "G".repeat(130);
    const site: Record<
      string,
      { status: number; body?: string; location?: string; type?: string }
    > = {
      "https://audit.test/": { status: 301, location: "https://www.audit.test/" },
      "https://www.audit.test/": {
        status: 200,
        body: html("Home", good, ["/a", "/old", "/missing", "https://other.test/x", "/file.pdf"]),
      },
      "https://www.audit.test/robots.txt": {
        status: 200,
        body: "User-agent: *\nDisallow: /private/",
        type: "text/plain",
      },
      "https://www.audit.test/a": { status: 200, body: html("", "", ["/private/x", "/"]) },
      "https://www.audit.test/old": { status: 301, location: "https://www.audit.test/a" },
      "https://www.audit.test/missing": { status: 404 },
    };
    const fakeOnce = (async (url: string) => {
      const r = site[url];
      if (!r) return { ok: true, status: 404, location: null, contentType: "text/html", body: "" };
      return {
        ok: true,
        status: r.status,
        location: r.location ?? null,
        contentType: r.type ?? "text/html",
        body: r.body ?? "",
      };
    }) as typeof import("../page-fetch.server").fetchOnce;
    const fakePage = (async () => ({
      ok: false,
      error: "none",
    })) as unknown as typeof import("../page-fetch.server").fetchPublicPage;
    const deps = { fetchOnce: fakeOnce, fetchPage: fakePage, fetch };

    const sub = unique();
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "A" });
    const pro = { id: userId, plan: "pro" as const };
    await assert.rejects(audit.startCrawl({ id: userId, plan: "free" }, deps), /Add a site first/);
    await sites.addSite(userId, "pro", "audit.test");
    await audit.startCrawl(pro, deps);
    await assert.rejects(audit.startCrawl(pro, deps), /already running/);
    let progress = await audit.crawlProgress(pro);
    for (let i = 0; i < 100 && progress?.status !== "done" && progress?.status !== "failed"; i++) {
      await new Promise((r) => setTimeout(r, 100));
      progress = await audit.crawlProgress(pro);
    }
    assert.equal(progress?.status, "done", progress?.error ?? "");
    const state = await audit.auditState(pro);
    const groups = Object.fromEntries(state.latest!.result.groups.map((g) => [g.type, g]));
    assert.deepEqual(
      groups["broken_page"]?.issues.map((i) => [i.url, i.linkedFrom]),
      [["https://www.audit.test/missing", ["https://www.audit.test/"]]],
    );
    assert.equal(groups["redirected_link"]?.issues[0]?.url, "https://www.audit.test/old");
    assert.equal(groups["missing_title"]?.issues[0]?.url, "https://www.audit.test/a");
    assert.equal(groups["missing_meta"]?.issues.length, 1);
    assert.equal(
      state.latest!.result.summary.pagesCrawled,
      4,
      "robots blocked, other site and files skipped",
    );
    assert.equal(state.used, 1);
    assert.match(state.latest!.result.speedNote, /not set up/);
    const inventory = await database.first<{ data: string }>(
      "SELECT data FROM site_pages WHERE site_id = (SELECT id FROM sites WHERE user_id = ? LIMIT 1)",
      [userId],
    );
    const saved = JSON.parse(inventory!.data) as Array<{ u: string; t: string; l: number[] }>;
    assert.deepEqual(
      saved.map((p) => p.u),
      ["https://www.audit.test/", "https://www.audit.test/a"],
      "only live pages are kept",
    );
    assert.deepEqual(saved[1]!.l, [0], "links are kept as positions, redirects resolved");

    await database.exec(
      "UPDATE site_crawls SET created_at = UTC_TIMESTAMP() WHERE site_id = (SELECT id FROM sites WHERE user_id = ? LIMIT 1)",
      [userId],
    );
    for (let i = 0; i < 3; i++) {
      await database.exec(
        "INSERT INTO site_crawls (user_id, site_id, status, page_limit) SELECT user_id, id, 'done', 500 FROM sites WHERE user_id = ?",
        [userId],
      );
    }
    // Crawls are counted from the usage record, which outlives a deleted site.
    await database.exec(
      `INSERT IGNORE INTO crawl_usage (crawl_id, user_id, url)
       SELECT c.id, c.user_id, s.url FROM site_crawls c JOIN sites s ON s.id = c.site_id
        WHERE c.user_id = ?`,
      [userId],
    );
    await assert.rejects(audit.startCrawl(pro, deps), /all 4 crawls/);
  });
});

describe("cluster architecture audit", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("adds posts with guessed types, checks links and stays on the site", async () => {
    const clusters = await import("./clusters.server");
    const sites = await import("./sites.server");
    const page = (title: string, links: string[]) =>
      `<html><head><title>${title}</title></head><body>${links.map((l) => `<a href="${l}">x</a>`).join("")}</body></html>`;
    const served: Record<string, string> = {
      "https://c.test/services/": page("Main offer", ["/contact/"]),
      "https://c.test/cost/": page("How much does it cost to hire a plumber?", [
        "/services/",
        "/vs/",
        "/should/",
      ]),
      "https://c.test/vs/": page("Copper vs plastic pipes: the actual difference", ["/cost/"]),
      "https://c.test/should/": page("Should I fix a leak myself?", [
        "/services/",
        "/cost/",
        "/vs/",
      ]),
    };
    const fake = (async (url: string) =>
      served[url]
        ? { ok: true, html: served[url], url, redirects: [] }
        : {
            ok: false,
            error: "404",
          }) as unknown as typeof import("../page-fetch.server").fetchPublicPage;

    const userId = await accounts.upsertGoogleUser({
      sub: unique(),
      email: `k${unique()}@example.com`,
      name: "K",
    });
    const pro = { id: userId, plan: "pro" as const };
    await assert.rejects(clusters.listClusters({ id: userId, plan: "starter" }), /Pro and above/);
    await sites.addSite(userId, "pro", "c.test");
    await assert.rejects(
      clusters.createCluster(pro, { name: "Plumbing", destination: "https://other.test/x" }),
      /not part of c\.test/,
    );
    const id = await clusters.createCluster(pro, {
      name: "Plumbing",
      destination: "c.test/services/",
    });
    const added = await clusters.addPosts(
      pro,
      id,
      ["https://c.test/cost/", "c.test/vs/", "https://c.test/should/", "https://c.test/cost"],
      fake,
    );
    assert.equal(added.added, 3, "the same page is not added twice");
    let [view] = await clusters.listClusters(pro);
    assert.deepEqual(
      view!.posts.map((p) => p.type),
      ["Cost", "Comparison", "Question"],
    );

    const result = await clusters.checkCluster(pro, id, fake);
    const by = Object.fromEntries(result.checks.map((c) => [c.id, c]));
    assert.equal(by["destination"]?.status, "pass");
    assert.deepEqual(by["to-destination"]?.items, [
      "Copper vs plastic pipes: the actual difference",
    ]);
    assert.deepEqual(result.nextToPublish, ["Examples", "Template", "Listicle"]);
    await assert.rejects(clusters.checkCluster(pro, id, fake), /a moment ago/);
    [view] = await clusters.listClusters(pro);
    assert.equal(view!.result?.passed, result.passed);

    const otherId = await accounts.upsertGoogleUser({
      sub: unique(),
      email: `o${unique()}@example.com`,
      name: "O",
    });
    const other = { id: otherId, plan: "pro" as const };
    await sites.addSite(other.id, "pro", "z.test");
    await assert.rejects(clusters.deleteCluster(other, id), /not found/);
    await clusters.setPostType(pro, id, view!.posts[2]!.id, "Brandjacking");
    [view] = await clusters.listClusters(pro);
    assert.equal(view!.posts[2]!.type, "Brandjacking");
    assert.equal(view!.result, null, "a change clears the old result");
  });

  it("suggests clusters from the crawl and creates the approved one", async () => {
    const clusters = await import("./clusters.server");
    const sites = await import("./sites.server");
    const userId = await accounts.upsertGoogleUser({
      sub: unique(),
      email: `s${unique()}@example.com`,
      name: "S",
    });
    const pro = { id: userId, plan: "pro" as const };
    const siteId = await sites.addSite(userId, "pro", "s.test");
    assert.equal((await clusters.suggest(pro)).ready, false, "no crawl yet");
    const page = (path: string, t: string, l: number[] = []) => ({
      u: `https://s.test${path}`,
      t,
      l,
    });
    await database.exec(
      "INSERT INTO site_pages (site_id, data, crawled_at) VALUES (?, ?, UTC_TIMESTAMP())",
      [
        siteId,
        JSON.stringify([
          page("/", "Home"),
          page("/services/plumbing/", "Plumbing services"),
          page("/plumbing-cost/", "How much does it cost to hire a plumber?", [1]),
          page("/plumbing-vs-diy/", "Plumber vs DIY plumbing repairs", [1]),
        ]),
      ],
    );
    const s = await clusters.suggest(pro);
    assert.ok(s.ready);
    const [first] = s.suggestions.clusters;
    assert.equal(first?.destination, "https://s.test/services/plumbing/");
    assert.deepEqual(
      first?.posts.map((p) => p.type),
      ["Cost", "Comparison"],
    );
    await assert.rejects(
      clusters.acceptSuggestion(pro, {
        name: "Plumbing",
        destination: first!.destination,
        posts: [{ url: "https://x.test/a" }],
      }),
      /not part of s\.test/,
    );
    await clusters.acceptSuggestion(pro, {
      name: "Plumbing",
      destination: first!.destination,
      posts: first!.posts.map((p) => ({
        ...p,
        type: p.type === "Comparison" ? "Question" : p.type,
      })),
    });
    const [view] = await clusters.listClusters(pro);
    assert.deepEqual(
      view!.posts.map((p) => p.type),
      ["Cost", "Question"],
    );
    const again = await clusters.suggest(pro);
    assert.ok(again.ready && again.suggestions.clusters[0]?.existing === "Plumbing");
  });
});

describe("competitor keyword matrix", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("queues SERPs once, shares them, saves snapshots and keeps history", async () => {
    const matrix = await import("./matrix.server");
    const dfsMod = await import("./dataforseo.server");
    const sites = await import("./sites.server");
    process.env["DATAFORSEO_LOGIN"] = "test";
    process.env["DATAFORSEO_PASSWORD"] = "test";
    const kw = `forex broker ${unique()}`;
    const posted: string[] = [];
    let taskNo = 0;
    const ready: string[] = [];
    const tags = new Map<string, string>();
    const reply = (tasks: unknown[], cost = 0) =>
      new Response(JSON.stringify({ status_code: 20000, cost, tasks }), { status: 200 });
    const fakeFetch = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/serp/google/organic/task_post")) {
        const body = JSON.parse(String(init?.body)) as Array<{ tag: string }>;
        return reply(
          body.map((b) => {
            const id = `t${++taskNo}`;
            posted.push(b.tag);
            tags.set(id, b.tag);
            ready.push(id);
            return { id, status_code: 20100, status_message: "ok", data: { tag: b.tag } };
          }),
          body.length * 0.0012,
        );
      }
      if (url.endsWith("/serp/google/organic/tasks_ready")) {
        const list = ready.splice(0).map((id) => ({ id, tag: tags.get(id) }));
        return reply([{ id: "r", status_code: 20000, status_message: "ok", result: list }]);
      }
      if (url.includes("/serp/google/organic/task_get/advanced/")) {
        return reply([
          {
            id: "g",
            status_code: 20000,
            status_message: "ok",
            result: [
              {
                items: [
                  {
                    type: "organic",
                    rank_group: 1,
                    domain: "www.rival.test",
                    url: "https://www.rival.test/a",
                    title: "A",
                  },
                  { type: "paid", rank_group: 1, domain: "ads.test" },
                  {
                    type: "organic",
                    rank_group: 7,
                    domain: "m.test",
                    url: "https://m.test/b",
                    title: "B",
                  },
                ],
              },
            ],
          },
        ]);
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;
    const realFetch = globalThis.fetch;
    globalThis.fetch = fakeFetch;
    try {
      const userId = await accounts.upsertGoogleUser({
        sub: unique(),
        email: `m${unique()}@example.com`,
        name: "M",
      });
      const pro = { id: userId, plan: "pro" as const };
      await assert.rejects(
        matrix.addKeywords({ id: userId, plan: "starter" }, [kw]),
        /Pro and above/,
      );
      await sites.addSite(userId, "pro", "m.test");
      await assert.rejects(matrix.addKeywords(pro, [kw]), /country/);
      await matrix.saveSettings(pro, {
        location: 2710,
        device: "mobile",
        competitors: ["https://www.Rival.test/", "m.test"],
      });
      const first = await matrix.addKeywords(pro, [kw, ` ${kw.toUpperCase()} `]);
      assert.deepEqual(first, { added: 1, queued: 1 });
      assert.equal((await matrix.matrixState(pro)).waiting, 1);

      await matrix.collectJob();
      const state = await matrix.matrixState(pro);
      const row = state.rows[0]!;
      assert.equal(row.you, 7);
      assert.deepEqual(row.competitors, [1], "your own site is never a competitor");
      assert.equal(row.gap, "Dominated");
      assert.equal(state.waiting, 0);

      // A second account tracking the same search in the same country uses the stored result.
      const otherId = await accounts.upsertGoogleUser({
        sub: unique(),
        email: `n${unique()}@example.com`,
        name: "N",
      });
      const other = { id: otherId, plan: "pro" as const };
      await sites.addSite(otherId, "pro", "rival.test");
      await matrix.saveSettings(other, { location: 2710, device: "mobile", competitors: [] });
      assert.deepEqual(await matrix.addKeywords(other, [kw]), { added: 1, queued: 0 });
      assert.equal((await matrix.matrixState(other)).rows[0]?.gap, "Defend");
      assert.equal(posted.length, 1, "paid for once");

      // History: an older snapshot is used for the comparison.
      await database.exec(
        `INSERT INTO matrix_snapshots (keyword_id, location, captured_on, you, your_url, competitors, gap)
         VALUES (?, 2710, UTC_DATE() - INTERVAL 4 MONTH, 15, NULL, '[]', 'Contest')`,
        [row.keywordId],
      );
      const compared = await matrix.matrixState(pro, 3);
      assert.equal(compared.rows[0]?.before?.you, 15);
      assert.equal((await matrix.keywordHistory(pro, row.keywordId)).length, 2);

      await assert.rejects(matrix.refreshKeyword(pro, row.keywordId), /Agency/);
      await assert.rejects(matrix.keywordHistory(other, row.keywordId), /not found/);
      assert.ok((await dfsMod.spentThisMonth(userId)) > 0);
      await assert.rejects(dfsMod.checkBudget(userId, 0.0001, 0.0012, "serp"), /budget/);
      const serp = await matrix.keywordSerp(pro, row.keywordId);
      assert.equal(serp?.items.length, 2);
      assert.equal(serp?.info?.organic, 2);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("pulls keyword ideas once a month and shows Agency 36 months", async () => {
    const matrix = await import("./matrix.server");
    const sites = await import("./sites.server");
    process.env["DATAFORSEO_LOGIN"] = "test";
    process.env["DATAFORSEO_PASSWORD"] = "test";
    assert.equal(matrix.matrixHistoryMonths("agency"), 36);
    assert.equal(matrix.matrixHistoryMonths("pro"), 12);
    const ranked: Record<string, Array<[string, number, number, string]>> = {
      "ideas.test": [["prop firm south africa", 4, 900, "commercial"]],
      "rival-one.test": [
        ["prop firm south africa", 2, 900, "commercial"],
        ["what is a pip", 5, 4000, "informational"],
      ],
      "rival-two.test": [["what is a pip", 1, 4000, "informational"]],
    };
    let calls = 0;
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (!url.endsWith("/dataforseo_labs/google/ranked_keywords/live"))
        return new Response("{}", { status: 404 });
      calls += 1;
      const [body] = JSON.parse(String(init?.body)) as Array<{ target: string }>;
      const items = (ranked[body!.target] ?? []).map(([keyword, rank, volume, intent]) => ({
        keyword_data: {
          keyword,
          keyword_info: { search_volume: volume, cpc: 1.234 },
          search_intent_info: { main_intent: intent },
        },
        ranked_serp_element: { serp_item: { rank_group: rank, url: `https://${body!.target}/x` } },
      }));
      return new Response(
        JSON.stringify({
          status_code: 20000,
          cost: 0.02,
          tasks: [{ id: "x", status_code: 20000, status_message: "ok", result: [{ items }] }],
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    try {
      const userId = await accounts.upsertGoogleUser({
        sub: unique(),
        email: `i${unique()}@example.com`,
        name: "I",
      });
      const pro = { id: userId, plan: "pro" as const };
      await sites.addSite(userId, "pro", "ideas.test");
      await matrix.saveSettings(pro, {
        location: 2710,
        device: "mobile",
        competitors: ["rival-one.test", "rival-two.test"],
      });
      const state = await matrix.refreshIdeas(pro);
      assert.equal(calls, 3, "your site plus each competitor");
      const pip = state.ideas.find((i) => i.keyword === "what is a pip")!;
      assert.deepEqual(
        pip.competitors.map((c) => [c.domain, c.rank]),
        [
          ["rival-one.test", 5],
          ["rival-two.test", 1],
        ],
      );
      assert.equal(pip.you, null);
      assert.equal(state.ideas[0]?.keyword, "what is a pip", "shared by more competitors first");
      const prop = state.ideas.find((i) => i.keyword === "prop firm south africa")!;
      assert.equal(prop.you, 4);
      assert.equal(prop.intent, "Transactional");
      assert.equal(prop.cpc, 1.23);
      await assert.rejects(matrix.refreshIdeas(pro), /last 30 days/);
      assert.equal(calls, 3);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe("team and client seats", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("lets team members work in the owner's account and keeps clients view only", async () => {
    const team = await import("./team.server");
    const sites = await import("./sites.server");
    const ctx = await import("./request-context.server");
    const as = <T>(method: string, task: () => Promise<T>) =>
      ctx.runWithRequest(new Request("http://app.test/", { method }), task);
    const person = async (tag: string) => {
      const email = `${tag}${unique()}@example.com`;
      const id = await accounts.upsertGoogleUser({ sub: unique(), email, name: tag });
      return { id, email, token: await accounts.createSession(id) };
    };
    const owner = await person("owner");
    await database.exec("UPDATE users SET plan = 'agency' WHERE id = ?", [owner.id]);
    const siteA = await sites.addSite(owner.id, "agency", "client-a.test");
    const siteB = await sites.addSite(owner.id, "agency", "client-b.test");
    await sites.setActiveSite(owner.id, siteA);
    const ownerUser = (await as("GET", () => accounts.userForSession(owner.token)))!;
    assert.equal(ownerUser.role, "owner");

    const mate = await person("mate");
    const client = await person("client");
    const late = `late${unique()}@example.com`;
    await team.invite(ownerUser, { email: mate.email, role: "team", siteIds: [] });
    // Client view is paused: invites are refused, but the view only protection is kept and
    // tested through a membership added directly.
    await assert.rejects(
      team.invite(ownerUser, { email: client.email, role: "client", siteIds: [siteB] }),
      /paused/,
    );
    await database.exec(
      "INSERT INTO workspace_members (owner_id, member_id, email, role, site_ids, accepted_at) VALUES (?, ?, ?, 'client', ?, UTC_TIMESTAMP())",
      [owner.id, client.id, client.email, JSON.stringify([siteB])],
    );
    await team.invite(ownerUser, { email: late, role: "team", siteIds: [] });
    await assert.rejects(
      team.invite(ownerUser, { email: `x${unique()}@example.com`, role: "team", siteIds: [] }),
      /seats are in use/,
    );
    await assert.rejects(
      team.invite(ownerUser, { email: `y${unique()}@example.com`, role: "client", siteIds: [] }),
      /paused/,
    );

    // The team member switches into the owner's account and works on its data.
    let mateUser = (await as("GET", () => accounts.userForSession(mate.token)))!;
    assert.deepEqual(
      mateUser.workspaces.map((w) => w.ownerId),
      [owner.id],
    );
    await as("POST", () => team.switchWorkspace(mateUser, owner.id));
    await as("POST", async () => {
      mateUser = (await accounts.userForSession(mate.token))!;
      assert.equal(mateUser.id, owner.id);
      assert.equal(mateUser.role, "team");
      assert.equal(mateUser.email, mate.email, "the menu still shows the person");
      await sites.setActiveSite(owner.id, siteB);
      assert.equal(await sites.activeSiteId(owner.id), siteB);
      await assert.rejects(
        team.invite(mateUser, { email: `z${unique()}@example.com`, role: "team", siteIds: [] }),
        /owner/,
      );
    });
    // The owner's own choice of site is untouched by the team member's.
    await as("GET", async () => {
      await accounts.userForSession(owner.token);
      assert.equal(await sites.activeSiteId(owner.id), siteA);
    });

    // The client sees only the shared site and cannot change anything.
    const clientUser = (await as("GET", () => accounts.userForSession(client.token)))!;
    await as("POST", () => team.switchWorkspace(clientUser, owner.id));
    await as("GET", async () => {
      const u = (await accounts.userForSession(client.token))!;
      assert.equal(u.role, "client");
      assert.deepEqual(
        (await sites.listSites(owner.id)).map((s) => s.id),
        [siteB],
      );
      assert.equal(await sites.activeSiteId(owner.id), siteB);
    });
    await as("POST", async () => {
      await accounts.userForSession(client.token);
      await assert.rejects(sites.addSite(owner.id, "agency", "new.test"), /view only/);
      await assert.rejects(sites.setActiveSite(owner.id, siteA), /not in your account/);
    });

    // Someone invited before they had an account joins when they first sign in.
    const lateId = await accounts.upsertGoogleUser({ sub: unique(), email: late, name: "Late" });
    const lateUser = (await as("GET", async () =>
      accounts.userForSession(await accounts.createSession(lateId)),
    ))!;
    assert.equal(lateUser.workspaces.length, 1);

    // Seats end when the owner leaves Agency.
    await database.exec("UPDATE users SET plan = 'pro' WHERE id = ?", [owner.id]);
    const after = (await as("GET", () => accounts.userForSession(mate.token)))!;
    assert.equal(after.id, mate.id);
    assert.equal(after.role, "owner");
    assert.equal(after.workspaces.length, 0);
    await database.exec("UPDATE users SET plan = 'agency' WHERE id = ?", [owner.id]);
    const members = (await team.teamState(ownerUser)).members;
    await team.removeMember(ownerUser, members.find((m) => m.email === mate.email)!.id);
    const removed = (await as("GET", () => accounts.userForSession(mate.token)))!;
    assert.equal(removed.id, mate.id);
  });
});

describe("white-label report branding", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("checks the branding and keeps it to Agency owners", async () => {
    const brand = await import("./branding.server");
    assert.throws(() => brand.cleanBranding({ name: "", color: "#ffffff" }), /name/);
    assert.throws(() => brand.cleanBranding({ name: "A", color: "red" }), /colour/);
    assert.throws(
      () =>
        brand.cleanBranding({
          name: "A",
          color: "#ffffff",
          logo: "data:image/svg+xml;base64,PHN2Zz4=",
        }),
      /PNG, JPG or WebP/,
    );
    const clean = brand.cleanBranding({
      name: "  Acme   Digital ",
      color: "#E85410",
      contact: "hi",
      logo: "data:image/png;base64,iVBORw0KGgo=",
    });
    assert.deepEqual(clean, {
      name: "Acme Digital",
      color: "#e85410",
      contact: "hi",
      logo: "data:image/png;base64,iVBORw0KGgo=",
    });

    const id = await accounts.upsertGoogleUser({
      sub: unique(),
      email: `b${unique()}@example.com`,
      name: "B",
    });
    const base = {
      email: "x",
      name: null,
      avatarUrl: null,
      searchConsoleConnected: false,
      personId: id,
      workspace: null,
      workspaces: [],
    };
    await assert.rejects(
      brand.saveBranding({ ...base, id, plan: "pro", role: "owner" }, clean),
      /Agency/,
    );
    await assert.rejects(
      brand.saveBranding({ ...base, id, plan: "agency", role: "team" }, clean),
      /owner/,
    );
    await brand.saveBranding({ ...base, id, plan: "agency", role: "owner" }, clean);
    assert.equal((await brand.brandingFor(id, "agency"))?.name, "Acme Digital");
    assert.equal(
      await brand.brandingFor(id, "pro"),
      null,
      "a downgraded account prints as ForgeXD",
    );
  });
});
