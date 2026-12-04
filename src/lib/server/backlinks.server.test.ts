// Integration test for backlinks: every part refreshed through faked Live
// calls, broken linked pages found by status checks, redirect suggestions,
// the competitor gap redone when competitors change, and the This week
// action. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");
process.env["DATAFORSEO_LOGIN"] ??= "test";
process.env["DATAFORSEO_PASSWORD"] ??= "test";

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const bl = await import("./backlinks.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

function fakeApi(host: string, calls: string[]) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const path = String(input).replace(/^https:\/\/api\.dataforseo\.com\/v3/, "");
    calls.push(path);
    const body = (JSON.parse(String(init?.body)) as Array<Record<string, unknown>>)[0]!;
    let result: unknown = {};
    if (path.includes("/summary/"))
      result = {
        backlinks: 900,
        referring_domains: 120,
        referring_domains_nofollow: 30,
        rank: 200,
      };
    else if (path.includes("timeseries"))
      result = {
        items: [
          {
            date: "2026-11-22 00:00:00 +00:00",
            new_referring_domains: 4,
            lost_referring_domains: 1,
          },
          {
            date: "2026-11-29 00:00:00 +00:00",
            new_referring_domains: 2,
            lost_referring_domains: 3,
          },
        ],
      };
    else if (path.includes("referring_domains/live"))
      result = {
        items: [
          body["backlinks_status_type"] === "lost"
            ? { domain: "lostsite.com", rank: 500, lost_date: "2026-11-25 00:00:00 +00:00" }
            : { domain: "newsite.com", rank: 300, first_seen: "2026-11-20 00:00:00 +00:00" },
        ],
      };
    else if (path.includes("domain_pages"))
      result = {
        items: [
          { page: `https://${host}/order-blocks-old/`, page_summary: { referring_domains: 9 } },
          {
            page: `https://${host}/what-are-order-blocks/`,
            page_summary: { referring_domains: 4 },
          },
        ],
      };
    else if (path.includes("domain_intersection")) {
      assert.deepEqual(body["exclude_targets"], [host]);
      result = {
        items: [
          {
            domain_intersection: {
              "1": { target: "forexsite.com", rank: 450, backlinks_spam_score: 3 },
            },
          },
        ],
      };
    }
    return new Response(
      JSON.stringify({
        status_code: 20000,
        cost: 0.03,
        tasks: [{ id: "x", status_code: 20000, status_message: "Ok.", result: [result] }],
      }),
    );
  }) as typeof fetch;
}

describe("backlinks", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("refreshes every part, finds broken linked pages and redoes the gap when competitors change", async () => {
    const sub = `bl${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "B" });
    await database.exec("UPDATE users SET plan = 'pro' WHERE id = ?", [userId]);
    const host = `bl${unique()}.example.com`;
    const siteId = await sites.addSite(userId, "pro", `https://${host}`);
    const calls: string[] = [];
    const f = fakeApi(host, calls);
    const status = async (url: string) => (url.includes("-old/") ? 404 : 200);

    assert.equal(await bl.refreshDue(siteId, f, status), 6);
    assert.equal(await bl.refreshDue(siteId, f, status), 0, "nothing due straight after");

    const user = { id: userId, plan: "pro" as const };
    const s = await bl.backlinksState(user);
    assert.equal(s.summary?.referringDomains, 120);
    assert.equal(s.weeks.length, 2);
    assert.equal(s.newDomains[0]?.domain, "newsite.com");
    assert.equal(s.lostDomains[0]?.lostDate, "2026-11-25");
    assert.deepEqual(s.broken, [
      {
        page: `https://${host}/order-blocks-old/`,
        status: 404,
        referringDomains: 9,
        redirectTo: `https://${host}/what-are-order-blocks/`,
      },
    ]);
    assert.deepEqual(s.gap, { competitors: [], list: [] });
    assert.equal(s.topPages.length, 2);
    assert.equal(await bl.linksToPage(siteId, `https://${host}/what-are-order-blocks`), 4);

    // Adding competitors redoes the gap at once, and only the gap.
    await database.exec(
      "INSERT INTO matrix_settings (site_id, location, device, competitors) VALUES (?, 2710, 'mobile', ?)",
      [siteId, JSON.stringify(["forexsite-rival.com"])],
    );
    calls.length = 0;
    assert.equal(await bl.refreshDue(siteId, f, status), 1);
    assert.equal(calls.length, 1);
    assert.match(calls[0]!, /domain_intersection/);
    const again = await bl.backlinksState(user);
    assert.deepEqual(
      again.gap?.list.map((d) => d.domain),
      ["forexsite.com"],
    );

    // Starter sees no gap or page list.
    const starter = await bl.backlinksState({ id: userId, plan: "starter" });
    assert.equal(starter.gap, null);
    assert.deepEqual(starter.topPages, []);

    // This week offers the redirect.
    const actions = await import("./actions.server");
    const list = await actions.candidates(user, { id: siteId, url: `https://${host}` });
    const redirect = list.find((a) => a.kind === "redirect");
    assert.equal(redirect?.title, "Redirect /order-blocks-old/ to /what-are-order-blocks/");
    assert.equal(redirect?.valueLabel, "9 sites link to it");
  });

  it("gives Free nothing", async () => {
    const sub = `bf${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "F" });
    const s = await bl.backlinksState({ id: userId, plan: "free" });
    assert.equal(s.available, false);
  });
});
