// "Your progress since you joined": the same length of time before and now, for
// clicks, impressions, page one, AI answers and AI visits (Ndumiso, 8 December 2026).
// Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const { sinceJoined } = await import("./since-joined.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => iso(new Date(Date.now() - n * 86_400_000));

async function newSite(joinedDaysAgo: number) {
  const sub = `sj${unique()}`;
  const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "S" });
  const siteId = await sites.addSite(userId, "pro", `https://sj${unique()}.example.com`);
  await database.exec("UPDATE sites SET created_at = ? WHERE id = ?", [
    `${daysAgo(joinedDaysAgo)} 09:00:00`,
    siteId,
  ]);
  return { userId, siteId };
}

async function days(siteId: number, from: number, to: number, clicks: number, impressions: number) {
  for (let d = from; d >= to; d--)
    await database.exec(
      "INSERT INTO gsc_daily (site_id, day, clicks, impressions, ctr, position) VALUES (?, ?, ?, ?, 0.01, 8)",
      [siteId, daysAgo(d), clicks, impressions],
    );
}

describe("since you joined", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("compares the 28 days before joining with the latest 28, gains and falls alike", async () => {
    const { userId, siteId } = await newSite(60);
    await days(siteId, 88, 61, 10, 1000); // before joining
    await days(siteId, 60, 31, 12, 1100);
    await days(siteId, 30, 3, 15, 800); // latest 28 days
    // Page one: the last full week before joining, and the latest week.
    const before = daysAgo(70);
    const latest = daysAgo(5);
    const q = (week: string, item: string, position: number) =>
      database.exec(
        `INSERT INTO gsc_weekly_rows (site_id, week, dim, item_hash, item, clicks, impressions, position)
         VALUES (?, ?, 'query', SHA1(?), ?, 1, 50, ?)`,
        [siteId, week, item, item, position],
      );
    await q(before, "a", 4);
    await q(before, "b", 14);
    await q(latest, "a", 3);
    await q(latest, "b", 9);
    await q(latest, "c", 7);
    // AI answers: first tracked week against the latest.
    const ids: number[] = [];
    for (const question of ["one", "two", "three"])
      ids.push(
        Number(
          (
            await database.exec("INSERT INTO ai_questions (site_id, question) VALUES (?, ?)", [
              siteId,
              question,
            ])
          ).insertId,
        ),
      );
    const answer = (id: number, week: string, cited: number) =>
      database.exec(
        `INSERT INTO ai_answers (site_id, question_id, platform, week, cited, named, answer, sources, fanout, fetched_at)
         VALUES (?, ?, 'chatgpt', ?, ?, 0, '', '[]', '[]', UTC_TIMESTAMP())`,
        [siteId, id, week, cited],
      );
    for (const id of ids) await answer(id, daysAgo(56), id === ids[0] ? 1 : 0);
    for (const id of ids) await answer(id, daysAgo(7), id === ids[2] ? 0 : 1);
    // AI visits: two Analytics reads that do not overlap.
    for (const [end, sessions] of [
      [daysAgo(58), 4],
      [daysAgo(2), 19],
    ] as const)
      await database.exec(
        "INSERT INTO ga4_reports (site_id, property, end_on, data, fetched_at) VALUES (?, 'p', ?, ?, ?)",
        [siteId, end, JSON.stringify({ ai: { sessions } }), `${end} 10:00:00`],
      );

    const got = await sinceJoined(siteId, userId);
    assert.ok(got);
    assert.equal(got.firstCheckOn, null);
    const m = Object.fromEntries(got.measures.map((x) => [x.key, x]));
    assert.deepEqual([m["clicks"]!.before, m["clicks"]!.now], [280, 420]);
    assert.deepEqual([m["impressions"]!.before, m["impressions"]!.now], [28_000, 22_400]);
    assert.deepEqual([m["page1"]!.before, m["page1"]!.now], [1, 3]);
    assert.deepEqual(
      [m["ai_cited"]!.before, m["ai_cited"]!.beforeOf, m["ai_cited"]!.now, m["ai_cited"]!.of],
      [1, 3, 2, 3],
    );
    assert.deepEqual([m["ai_visits"]!.before, m["ai_visits"]!.now], [4, 19]);
  });

  it("waits for 28 full days after joining before comparing clicks", async () => {
    const { userId, siteId } = await newSite(10);
    await days(siteId, 40, 3, 10, 1000);
    const got = await sinceJoined(siteId, userId);
    assert.ok(got);
    assert.equal(
      got.measures.some((m) => m.key === "clicks"),
      false,
    );
    assert.equal(got.firstCheckOn, daysAgo(10 - 31));
  });
});
