// Sales by channel (9 December 2026): the tab's state from the latest Analytics
// report, search against ads, brand searches by month, and the owner's values.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";
import { buildChannelReport, fullMonths } from "../channels";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");
const database = hasDb ? await import("./db.server") : null;

describe("sales by channel", { skip: !hasDb }, () => {
  after(async () => {
    await database?.closeDatabase();
  });

  it("builds the tab from the Analytics report and keeps the owner's values", async () => {
    const accounts = await import("./accounts.server");
    const sites = await import("./sites.server");
    const sales = await import("./sales.server");
    const sub = `sl${Date.now()}${Math.random().toString().slice(2, 7)}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "S" });
    const siteId = await sites.addSite(userId, "pro", `https://${sub}.example.com`);
    await database!.exec(
      "UPDATE sites SET ga4_property = 'properties/1', brand_terms = 'acme' WHERE id = ?",
      [siteId],
    );
    const months = fullMonths(new Date().toISOString().slice(0, 10), 12);
    const channels = buildChannelReport(
      months.flatMap((m) => [
        {
          month: m,
          group: "Organic Search",
          source: "google",
          sessions: 900,
          leads: 27,
          revenue: 0,
        },
        { month: m, group: "Paid Search", source: "google", sessions: 300, leads: 6, revenue: 0 },
      ]),
      months,
      Object.fromEntries(months.map((m) => [m, 600])),
    );
    await database!.exec(
      "INSERT INTO ga4_reports (site_id, property, end_on, data, fetched_at) VALUES (?, 'properties/1', UTC_DATE(), ?, UTC_TIMESTAMP())",
      [
        siteId,
        JSON.stringify({
          start: "x",
          end: "y",
          ai: {
            sessions: 0,
            prevSessions: 0,
            engaged: 0,
            keyEvents: 0,
            byAssistant: [],
            pages: [],
          },
          organic: { sessions: 1, prevSessions: 1, keyEvents: 0, keySessions: 0, pages: [] },
          propertySessions: 10,
          propertyKeyEvents: 0,
          channels,
        }),
      ],
    );
    await database!.exec(
      `INSERT INTO gsc_weekly_rows (site_id, week, dim, item_hash, item, clicks, impressions, position)
       VALUES (?, ?, 'query', SHA1('acme login'), 'acme login', 40, 100, 1)`,
      [siteId, `${months.at(-1)}-03`],
    );

    const pro = { id: userId, plan: "pro" as const };
    let state = await sales.salesState(pro);
    assert.equal(state?.analytics, "ready");
    // The fixture has no key events and no revenue: the tracking check says so first.
    assert.equal(state?.tracking?.status, "no_key_events");
    assert.equal(state?.money?.searchLeads, 27);
    assert.equal(state?.money?.paidCostPerLead, 100);
    assert.equal(state?.money?.searchCostPerLead, null, "no spend given yet");
    assert.equal(state?.brand?.clicks.at(-1), 40);

    await assert.rejects(
      sales.saveValues({ ...pro, role: "team" }, { seoSpend: 1, leadValue: 1 }),
      /owner/,
    );
    await sales.saveValues({ ...pro, role: "owner" }, { seoSpend: 810, leadValue: 40 });
    state = await sales.salesState(pro);
    assert.equal(state?.money?.searchCostPerLead, 30);
    assert.equal(state?.money?.searchValue, 1080);

    const free = await sales.salesState({ id: userId, plan: "free" });
    assert.equal(free?.available, false);
    assert.equal(free?.channels, null, "Free sees sample numbers, not its own");
  });
});
