// Integration test for paid data safety (Ndumiso, 7 December 2026): the budget
// is held before a call is posted, so calls at the same moment cannot both pass
// on the same money; spend is recorded by feature; and a run of provider
// failures pauses every paid call for an hour. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const dfs = await import("./dataforseo.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

describe("which failures pause paid data", () => {
  it("counts provider trouble, not a bad request", () => {
    assert.equal(dfs.providerProblem(503), true);
    assert.equal(dfs.providerProblem(200, 50000), true);
    assert.equal(dfs.providerProblem(200, 40203), true, "spending limit on the account");
    assert.equal(dfs.providerProblem(200, 40501), false, "a bad request");
    assert.equal(dfs.providerProblem(404), false);
  });
});

describe("paid data safety", { skip: !hasDb }, () => {
  after(async () => {
    await database.exec("DELETE FROM dfs_health WHERE id = 1").catch(() => undefined);
    await database.closeDatabase();
  });

  async function account() {
    const sub = `ds${unique()}`;
    return accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "S" });
  }

  it("holds the budget, so calls at the same moment cannot spend the same money", async () => {
    const userId = await account();
    // A $1 month: five calls of $0.30 start together; only three fit.
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => dfs.checkBudget(userId, 1, 0.3, "backlinks")),
    );
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 3);
    assert.equal(results.filter((r) => r.status === "rejected").length, 2);
    // Recording the real cost takes it off the hold; the month counts it once.
    await dfs.recordSpend(userId, 0.1, "backlinks");
    assert.equal(Number((await dfs.spentThisMonth(userId)).toFixed(4)), 0.1);
    // A hold past 15 minutes stops counting.
    await database.exec(
      "UPDATE dfs_holds SET created_at = UTC_TIMESTAMP() - INTERVAL 20 MINUTE WHERE user_id = ?",
      [userId],
    );
    await dfs.checkBudget(userId, 1, 0.8, "backlinks");
  });

  it("records spend by feature", async () => {
    const userId = await account();
    await dfs.recordSpend(userId, 0.02, "serp");
    await dfs.recordSpend(userId, 0.03, "serp");
    await dfs.recordSpend(userId, 0.05, "reviews");
    const rows = await database.rows<{ feature: string; cost: number }>(
      "SELECT feature, cost FROM dfs_spend_feature WHERE user_id = ? ORDER BY feature",
      [userId],
    );
    assert.deepEqual(
      rows.map((r) => [r.feature, Number(Number(r.cost).toFixed(4))]),
      [
        ["reviews", 0.05],
        ["serp", 0.05],
      ],
    );
    const month = new Date().toISOString().slice(0, 7);
    assert.ok(
      (await dfs.spendByFeature(month)).some((r) => r.feature === "serp" && r.cost >= 0.05),
    );
  });

  it("pauses every paid call after five provider failures, keeps reading results, then resumes", async () => {
    process.env["DATAFORSEO_LOGIN"] = "login";
    process.env["DATAFORSEO_PASSWORD"] = "password";
    await database.exec("DELETE FROM dfs_health WHERE id = 1");
    let calls = 0;
    const down = (async () => {
      calls += 1;
      return Response.json(
        { status_code: 50000, status_message: "Internal error" },
        { status: 500 },
      );
    }) as unknown as typeof fetch;
    for (let i = 0; i < dfs.OUTAGE_FAILURES; i += 1)
      await assert.rejects(dfs.dfs("/serp/task_post", [{}], down), /unavailable right now/);
    assert.equal(calls, dfs.OUTAGE_FAILURES);
    // Paused: a paid call does not reach the provider at all.
    await assert.rejects(dfs.dfs("/serp/task_post", [{}], down), /unavailable right now/);
    assert.equal(calls, dfs.OUTAGE_FAILURES);
    // Reading results already paid for still goes ahead.
    const up = (async () =>
      Response.json({ status_code: 20000, cost: 0, tasks: [] })) as unknown as typeof fetch;
    assert.deepEqual(await dfs.dfs("/serp/tasks_ready", undefined, up), { cost: 0, tasks: [] });
    // After the hour, paid calls go again, and a success clears the count.
    await database.exec(
      "UPDATE dfs_health SET paused_until = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE id = 1",
    );
    assert.deepEqual(await dfs.dfs("/serp/task_post", [{}], up), { cost: 0, tasks: [] });
    // A bad request does not count towards a pause.
    const bad = (async () =>
      Response.json({
        status_code: 40501,
        status_message: "Invalid field",
      })) as unknown as typeof fetch;
    for (let i = 0; i < dfs.OUTAGE_FAILURES + 1; i += 1)
      await assert.rejects(dfs.dfs("/serp/task_post", [{}], bad), /try again later/);
    assert.deepEqual(await dfs.dfs("/serp/task_post", [{}], up), { cost: 0, tasks: [] });
    delete process.env["DATAFORSEO_LOGIN"];
    delete process.env["DATAFORSEO_PASSWORD"];
  });

  it("never shows the provider's name or raw message, and fails a refused search", async () => {
    process.env["DATAFORSEO_LOGIN"] = "login";
    process.env["DATAFORSEO_PASSWORD"] = "password";
    await database.exec("DELETE FROM dfs_health WHERE id = 1");
    const userId = await account();
    // A refused request whose message reads "Ok." (seen live on 7 December 2026).
    const refused = (async () =>
      Response.json(
        { status_code: 20000, status_message: "Ok." },
        { status: 402 },
      )) as unknown as typeof fetch;
    const error = await dfs
      .requestSerps(userId, 100, [`brief ${unique()}`], 2710, "desktop", refused)
      .catch((e: unknown) => e as Error);
    assert.ok(error instanceof dfs.DfsError);
    assert.match(error.message, /We have been notified/);
    assert.doesNotMatch(error.message, /DataForSEO|Ok\./);
    // The request goes through but every search in it is refused.
    const noFunds = (async () =>
      Response.json({
        status_code: 20000,
        status_message: "Ok.",
        cost: 0,
        tasks: [
          { id: "t1", status_code: 40200, status_message: "Payment Required.", data: { tag: "x" } },
        ],
      })) as unknown as typeof fetch;
    await assert.rejects(
      dfs.requestSerps(userId, 100, [`brief ${unique()}`], 2710, "desktop", noFunds),
      /We have been notified/,
    );
    await database.exec("DELETE FROM dfs_health WHERE id = 1");
    delete process.env["DATAFORSEO_LOGIN"];
    delete process.env["DATAFORSEO_PASSWORD"];
  });
});
