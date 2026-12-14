// Hourly jobs set aside what keeps failing, so a few sites or rows cannot take
// every slot from other accounts. Fake Search Console. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const archive = await import("./gsc-archive.server");
const actions = await import("./actions.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

async function connectedSite(token: string) {
  const sub = `jb${unique()}`;
  const id = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "J" });
  await accounts.saveGoogleConnection(id, {
    accessToken: token,
    refreshToken: "refresh",
    scope: "openid https://www.googleapis.com/auth/webmasters.readonly",
    expiresIn: 3600,
  });
  const url = `https://jb${unique()}.example.com`;
  const siteId = await sites.addSite(id, "starter", url);
  await database.exec("UPDATE sites SET gsc_property = ? WHERE id = ?", [`${url}/`, siteId]);
  return { id, siteId, url };
}

describe("hourly job back off", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("sets aside a site whose Search Console archive keeps failing", async () => {
    const token = `deny${unique()}`;
    const bad = await connectedSite(token);
    let badCalls = 0;
    const f = (async (_u: string, init?: RequestInit) => {
      const auth = String((init?.headers as Record<string, string>)?.["authorization"] ?? "");
      if (auth.includes(token)) {
        badCalls += 1;
        return new Response("forbidden", { status: 403 });
      }
      return Response.json({ rows: [] });
    }) as unknown as typeof fetch;

    await archive.archiveDue(10_000, f);
    assert.ok(badCalls > 0, "the failing site was tried");
    const held = await database.first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM job_backoff WHERE job = 'archive' AND item_id = ? AND until > UTC_TIMESTAMP()",
      [bad.siteId],
    );
    assert.equal(Number(held?.n), 1);

    const before = badCalls;
    await archive.archiveDue(10_000, f);
    assert.equal(badCalls, before, "not tried again while set aside");
  });

  it("looks at a done action that cannot be judged yet again in a week", async () => {
    const site = await connectedSite(`any${unique()}`);
    const insert = await database.exec(
      `INSERT INTO actions_done (site_id, action_key, kind, title, page, keyword, done_on, check_on, before_data)
       VALUES (?, 'losing:x', 'losing', 't', ?, NULL, UTC_DATE() - INTERVAL 60 DAY, UTC_DATE() - INTERVAL 32 DAY, '{}')`,
      [site.siteId, `${site.url}/p`],
    );
    await actions.checkDueActions(10_000);
    const row = await database.first<{ days: number; result: string | null }>(
      "SELECT DATEDIFF(check_on, UTC_DATE()) AS days, result FROM actions_done WHERE id = ?",
      [insert.insertId],
    );
    assert.equal(row?.result, null);
    assert.equal(Number(row?.days), 7);
  });
});
