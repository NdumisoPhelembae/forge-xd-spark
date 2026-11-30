// Integration tests for the weekly page watcher: the first check records a
// baseline, the next finds changes, a crawl records internal link changes,
// and 14 days later each change gets clicks before and after. Skipped
// without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const watch = await import("./page-watch.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;
const json = (data: unknown) => Response.json(data);

describe("page change watcher", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("baselines, finds changes, measures clicks before and after", async () => {
    const sub = `watch${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "W" });
    await accounts.saveGoogleConnection(userId, {
      accessToken: "token",
      refreshToken: "refresh",
      scope: "openid https://www.googleapis.com/auth/webmasters.readonly",
      expiresIn: 3600,
    });
    const siteUrl = `https://watch${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", siteUrl);
    await database.exec("UPDATE sites SET gsc_property = ? WHERE id = ?", [`${siteUrl}/`, siteId]);
    const guide = `${siteUrl}/guide`;
    const pricing = `${siteUrl}/pricing`;

    const f = (async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (body.dimensions?.[0] === "page")
        return json({ rows: [{ keys: [guide] }, { keys: [pricing] }] });
      // Page totals: 40 clicks in the 14 days before a change, 60 after.
      const start = String(body.startDate);
      return json({
        rows: [{ clicks: start < "2026-01-01" ? 40 : 60, impressions: 1000, position: 3 }],
      });
    }) as typeof fetch;

    const html = (title: string) =>
      `<html><head><title>${title}</title></head><body><h1>Guide</h1><p>${"word ".repeat(400)}</p></body></html>`;
    let version = "Old title";
    let pricingStatus = 200;
    const fetcher = async (url: string) =>
      url === guide
        ? {
            ok: true as const,
            status: 200,
            location: null,
            contentType: "text/html",
            body: html(version),
          }
        : pricingStatus === 200
          ? {
              ok: true as const,
              status: 200,
              location: null,
              contentType: "text/html",
              body: html("Pricing"),
            }
          : {
              ok: true as const,
              status: 301,
              location: `${siteUrl}/plans`,
              contentType: "text/html",
              body: "",
            };

    const site = { id: siteId, user_id: userId, gsc_property: `${siteUrl}/`, plan: "pro" as const };
    // First check: a baseline only.
    assert.equal(await watch.watchSite(site, f, fetcher), 0);
    // A week later the guide's title changed and pricing now redirects.
    version = "New title";
    pricingStatus = 301;
    assert.equal(await watch.watchSite(site, f, fetcher), 3);

    // A crawl that took internal links away from the guide.
    const before = [
      { u: guide, l: [] },
      ...Array.from({ length: 5 }, (_, i) => ({ u: `${siteUrl}/p${i}`, l: [0] })),
    ];
    const afterCrawl = [
      { u: guide, l: [] },
      ...Array.from({ length: 5 }, (_, i) => ({ u: `${siteUrl}/p${i}`, l: [] })),
    ];
    assert.equal(await watch.recordInboundChanges(siteId, before, afterCrawl), 1);

    let state = await watch.changesState(userId, "pro", siteId);
    assert.equal(state.watched, 2);
    assert.deepEqual(state.changes.map((c) => `${c.field}:${c.old}>${c.new}`).sort(), [
      "links_in:5>0",
      `redirect:>${siteUrl}/plans`,
      "status:200>301",
      "title:Old title>New title",
    ]);
    assert.ok(state.changes.every((c) => c.before === null));

    // Fourteen days on (plus the data lag): clicks before and after are filled in.
    await database.exec("UPDATE page_changes SET detected_on = '2026-01-01' WHERE site_id = ?", [
      siteId,
    ]);
    await watch.measureChanges(100, f);
    state = await watch.changesState(userId, "pro", siteId);
    const title = state.changes.find((c) => c.field === "title")!;
    assert.deepEqual(title.before, { clicks: 40, impressions: 1000, position: 3 });
    assert.deepEqual(title.after, { clicks: 60, impressions: 1000, position: 3 });

    // Free has no watcher.
    assert.equal((await watch.changesState(userId, "free", siteId)).available, false);
  });
});
