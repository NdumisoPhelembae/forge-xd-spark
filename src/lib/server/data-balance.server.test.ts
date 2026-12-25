// The low balance email (25 December 2026) and the admin's last check date.
// The provider and the mail server are stand ins. The database parts are
// skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");
process.env["DATAFORSEO_LOGIN"] ??= "test";
process.env["DATAFORSEO_PASSWORD"] ??= "test";
delete process.env["DATAFORSEO_LOW_BALANCE_USD"];

const database = await import("./db.server");
const { balanceLevel, checkBalance, shouldEmail } = await import("./data-balance.server");

describe("when to email about the balance", () => {
  it("sorts the balance", () => {
    assert.equal(balanceLevel(50), "ok");
    assert.equal(balanceLevel(10), "ok");
    assert.equal(balanceLevel(9.99), "low");
    assert.equal(balanceLevel(0.02), "empty");
    assert.equal(balanceLevel(-1), "empty");
  });

  it("emails when it gets worse, then reminds without flooding", () => {
    const now = new Date("2026-12-25T12:00:00Z");
    const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);
    assert.equal(shouldEmail("ok", null, null, now), false);
    assert.equal(shouldEmail("low", "ok", null, now), true);
    assert.equal(shouldEmail("low", "low", ago(1), now), false);
    assert.equal(shouldEmail("low", "low", ago(73), now), true);
    assert.equal(shouldEmail("empty", "low", ago(1), now), true);
    assert.equal(shouldEmail("empty", "empty", ago(5), now), false);
    assert.equal(shouldEmail("empty", "empty", ago(25), now), true);
  });
});

describe("balance check and last check date", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  const answer = (money: unknown) =>
    (async (url: string | URL | Request, init?: RequestInit) => {
      assert.match(String(url), /\/appendix\/user_data$/);
      assert.equal(init?.method, "GET", "reading the balance is a free GET");
      return Response.json({
        status_code: 20000,
        cost: 0,
        tasks: [{ id: "1", status_code: 20000, status_message: "Ok.", result: [{ money }] }],
      });
    }) as typeof fetch;

  it("emails once per level, resets after a top up, and never alarms on a missing figure", async () => {
    const mail = await import("./mail.server");
    const sent: string[] = [];
    mail.setSendHook(async (m) => {
      if (/balance/.test(m.subject)) sent.push(m.subject);
    });
    await database.exec(
      "UPDATE dfs_health SET balance_level = NULL, balance_emailed_at = NULL WHERE id = 1",
    );
    assert.equal(await checkBalance(answer({ balance: 42 })), "ok");
    assert.equal(sent.length, 0);
    assert.equal(await checkBalance(answer({ balance: 6.4 })), "low");
    assert.equal(await checkBalance(answer({ balance: 6.3 })), "low");
    assert.equal(sent.length, 1);
    assert.match(sent[0]!, /low: \$6\.40 left/);
    assert.equal(await checkBalance(answer({ balance: 0 })), "empty");
    assert.equal(await checkBalance(answer({ balance: 0 })), "empty");
    assert.equal(sent.length, 2);
    assert.match(sent[1]!, /empty/);
    assert.equal(await checkBalance(answer(undefined)), null);
    assert.equal(sent.length, 2, "no figure, no alarm");
    assert.equal(await checkBalance(answer({ balance: 50 })), "ok");
    assert.equal(await checkBalance(answer({ balance: 5 })), "low");
    assert.equal(sent.length, 3, "a new low after a top up emails again");

    // A failed email is tried again at the next hourly check.
    mail.setSendHook(async () => {
      throw new Error("mail down");
    });
    assert.equal(await checkBalance(answer({ balance: 50 })), "ok");
    assert.equal(await checkBalance(answer({ balance: 5 })), "low");
    mail.setSendHook(async (m) => {
      sent.push(m.subject);
    });
    assert.equal(await checkBalance(answer({ balance: 5 })), "low");
    assert.equal(sent.length, 4);
    mail.setSendHook(null);
  });

  it("finds the last Google check for the gap's keywords, however old", async () => {
    const accounts = await import("./accounts.server");
    const sites = await import("./sites.server");
    const { lastGapCheck } = await import("./gap-cpc.server");
    const tag = `${Date.now()}${Math.random().toString().slice(2, 8)}`;
    const userId = await accounts.upsertGoogleUser({
      sub: `lc${tag}`,
      email: `lc${tag}@example.com`,
      name: "L",
    });
    const url = `https://lc${tag}.example.com`;
    const siteId = await sites.addSite(userId, "pro", url);
    await database.exec("UPDATE sites SET cpc_location = 2710 WHERE id = ?", [siteId]);
    const row = (query: string) => ({
      query,
      clicks: 1,
      impressions: 1000,
      ctr: 0.001,
      position: 2,
    });
    const report = {
      id: 1,
      site: { id: siteId, url, brandTerms: "" },
      source: "csv" as const,
      settings: { brandTerms: [], cpc: 0, months: 1 },
      rows: [row(`one ${tag}`), row(`two ${tag}`)],
      createdAt: new Date().toISOString(),
    };
    assert.deepEqual(await lastGapCheck(report, "pro"), { at: null, recent: 0, of: 2 });
    await database.exec(
      "INSERT INTO dfs_serp (keyword, location, device, items, info, fetched_at) VALUES (?, 2710, 'mobile', '[]', '{}', UTC_TIMESTAMP() - INTERVAL 40 DAY), (?, 2710, 'mobile', '[]', '{}', UTC_TIMESTAMP() - INTERVAL 2 DAY)",
      [`one ${tag}`, `two ${tag}`],
    );
    const check = await lastGapCheck(report, "pro");
    assert.equal(check?.recent, 1);
    assert.equal(check?.of, 2);
    const days = (Date.now() - Date.parse(check!.at!)) / 86_400_000;
    assert.ok(days > 1.5 && days < 2.5, `newest check, got ${days} days`);
    assert.equal(await lastGapCheck(report, "free"), undefined);

    // The admin's list: paid sites with keywords, by their main country.
    const { siteChecks } = await import("./data-checks.server");
    const mine = async () => (await siteChecks()).find((s) => s.siteId === siteId);
    await database.exec("UPDATE users SET plan = 'pro' WHERE id = ?", [userId]);
    assert.equal(await mine(), undefined, "nothing to check yet");
    await database.exec(
      "INSERT INTO matrix_settings (site_id, location, device, competitors) VALUES (?, 2710, 'mobile', '[]')",
      [siteId],
    );
    for (const [keyword, days] of [
      ["a", 3],
      ["b", 25],
      ["c", null],
    ] as const) {
      const { insertId } = await database.exec(
        "INSERT INTO matrix_keywords (site_id, user_id, keyword, intent) VALUES (?, ?, ?, 'x')",
        [siteId, userId, keyword],
      );
      if (days !== null)
        await database.exec(
          "INSERT INTO matrix_snapshots (keyword_id, captured_on, competitors, gap, location) VALUES (?, UTC_DATE() - INTERVAL ? DAY, '[]', 'x', 2710)",
          [insertId, days],
        );
    }
    const listed = await mine();
    assert.equal(listed?.gap, null);
    assert.equal(listed?.competitors?.recent, 1);
    assert.equal(listed?.competitors?.of, 3);
    assert.equal(
      listed?.competitors?.at,
      new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10),
    );
    await database.exec("UPDATE users SET plan = 'free' WHERE id = ?", [userId]);
    assert.equal(await mine(), undefined, "free sites are not checked weekly");
  });
});
