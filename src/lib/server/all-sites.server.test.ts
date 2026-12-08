// All sites (8 December 2026): each site's clicks over 28 days against the 28
// before, and totals across sites. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const { allSitesState } = await import("./all-sites.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

describe("all sites", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("shows each site's clicks against the 28 days before, and the totals", async () => {
    const sub = `as${unique()}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "A" });
    const a = await sites.addSite(userId, "agency", `https://as${unique()}.example.com`);
    const b = await sites.addSite(userId, "agency", `https://as${unique()}.example.com`);
    for (let d = 3; d < 59; d++)
      await database.exec(
        "INSERT INTO gsc_daily (site_id, day, clicks, impressions, ctr, position) VALUES (?, ?, ?, 100, 0.1, 5)",
        [a, daysAgo(d), d < 31 ? 10 : 5],
      );
    const state = await allSitesState({ id: userId, plan: "agency" });
    assert.equal(state.sites.length, 2);
    const first = state.sites.find((s) => s.id === a)!;
    assert.deepEqual(first.clicks, { now: 280, before: 140 });
    assert.equal(state.sites.find((s) => s.id === b)!.clicks, null, "no data is not zero clicks");
    assert.equal(state.totals.clicks, 280);
    assert.equal(state.totals.before, 140);
  });
});
