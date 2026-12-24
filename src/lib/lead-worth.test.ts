import { test } from "node:test";
import assert from "node:assert/strict";
import { leadChange, rateRange, trackingCheck, valuePerLead, worthRange } from "./lead-worth";
import type { ChannelReport } from "./channels";

const months = ["2026-09", "2026-10", "2026-11"];
const report = (
  google: Array<[number, number]>,
  direct: Array<[number, number]> = [],
): ChannelReport => {
  const ch = (key: "google" | "direct", list: Array<[number, number]>) => {
    const ms = months.map((_, i) => ({
      sessions: 100,
      leads: list[i]?.[0] ?? 0,
      revenue: list[i]?.[1] ?? 0,
    }));
    return {
      key,
      months: ms,
      total: ms.reduce(
        (t, m) => ({
          sessions: t.sessions + m.sessions,
          leads: t.leads + m.leads,
          revenue: t.revenue + m.revenue,
        }),
        { sessions: 0, leads: 0, revenue: 0 },
      ),
    };
  };
  return { months, byChannel: [ch("google", google), ch("direct", direct)], adCost: null };
};

test("tracking check tells set up, missing, revenue only, suspect and too few visits apart", () => {
  assert.deepEqual(
    trackingCheck({ propertyKeyEvents: 0, organic: { sessions: 500, keySessions: 0 } }),
    { status: "no_key_events" },
  );
  assert.deepEqual(
    trackingCheck({
      propertyKeyEvents: 0,
      organic: { sessions: 500 },
      channels: report([[0, 900]]),
    }),
    { status: "revenue_only" },
  );
  assert.equal(
    trackingCheck({ propertyKeyEvents: 900, organic: { sessions: 500, keySessions: 400 } }).status,
    "suspect",
  );
  assert.equal(
    trackingCheck({ propertyKeyEvents: 3, organic: { sessions: 10, keySessions: 1 } }).status,
    "few_visits",
  );
  assert.deepEqual(
    trackingCheck({
      propertyKeyEvents: 40,
      keyEventNames: ["generate_lead"],
      organic: { sessions: 1000, keySessions: 20 },
    }),
    { status: "ok", names: ["generate_lead"], revenue: false, searchLeads: 20 },
  );
});

test("after a key event clean up, the last 7 days tell settling from still firing (24 December 2026)", () => {
  const base = { propertyKeyEvents: 900, keyEventNames: ["purchase", "sign_up", "Form"] };
  // 68% over 28 days, but 20% in the last 7: fixed, waiting for old days to leave.
  assert.deepEqual(
    trackingCheck({
      ...base,
      organic: {
        sessions: 1000,
        keySessions: 680,
        recent: { start: "2026-12-16", sessions: 200, keySessions: 40 },
      },
    }),
    {
      status: "settling",
      rate: 0.68,
      recentRate: 0.2,
      clearsOn: "2027-01-13",
      names: ["purchase", "sign_up", "Form"],
    },
  );
  // Still 70% in the last 7 days, and no event is named like a visit event: one fires too often.
  const still = trackingCheck({
    ...base,
    organic: {
      sessions: 1000,
      keySessions: 680,
      recent: { start: "2026-12-16", sessions: 200, keySessions: 140 },
    },
  });
  assert.equal(still.status, "suspect");
  assert.ok(still.status === "suspect" && still.ordinary.length === 0 && still.recentRate === 0.7);
  // A visit event is named, and too few recent visits to judge the last 7 days.
  const named = trackingCheck({
    propertyKeyEvents: 900,
    keyEventNames: ["page_view", "generate_lead"],
    organic: {
      sessions: 1000,
      keySessions: 900,
      recent: { start: "2026-12-16", sessions: 10, keySessions: 2 },
    },
  });
  assert.ok(named.status === "suspect" && named.recentRate === null);
  assert.ok(named.status === "suspect" && named.ordinary.join() === "page_view");
});

test("a lead is worth measured revenue per search lead, else the owner's figure, else nothing", () => {
  // 30 leads and $3,000 from Google over 3 months: $100 a lead. Direct revenue is ignored.
  assert.deepEqual(
    valuePerLead(
      report(
        [
          [10, 1000],
          [10, 1000],
          [10, 1000],
        ],
        [[5, 9000]],
      ),
      250,
    ),
    {
      value: 100,
      basis: "revenue",
    },
  );
  // Too few leads to trust revenue per lead: the entered value wins.
  assert.deepEqual(valuePerLead(report([[2, 5000]]), 250), { value: 250, basis: "entered" });
  assert.equal(valuePerLead(report([[20, 0]]), null), null);
  assert.equal(valuePerLead(null, 0), null);
});

test("the rate range is wide on few visits and narrow on many", () => {
  const [a, b] = rateRange(2, 40);
  const [c, d] = rateRange(200, 4000);
  assert.ok(a < 0.05 && b > 0.05 && b - a > 0.08);
  assert.ok(c < 0.05 && d > 0.05 && d - c < 0.02);
  assert.deepEqual(rateRange(0, 0), [0, 0]);
});

test("missed leads become a rounded down range, priced only with a value per lead", () => {
  const w = worthRange(40, { sessions: 4000, keySessions: 200 }, { value: 100, basis: "entered" })!;
  assert.ok(w.leadsLow < 40 && w.leadsHigh > 40);
  assert.equal(w.low, Math.floor(w.leadsLow * 100));
  assert.equal(w.high, Math.floor(w.leadsHigh * 100));
  const leadsOnly = worthRange(40, { sessions: 4000, keySessions: 200 }, null)!;
  assert.equal(leadsOnly.low, null);
  assert.equal(leadsOnly.basis, null);
  assert.equal(worthRange(0, { sessions: 4000, keySessions: 200 }, null), null);
  assert.equal(worthRange(5, { sessions: 4000, keySessions: 0 }, null), null);
});

test("a test's lead change is judged against the rest of the site, and only when clear", () => {
  // Too few leads on the page.
  assert.equal(
    leadChange({ pageBefore: 2, pageAfter: 4, siteBefore: 100, siteAfter: 100 }).verdict,
    "few_leads",
  );
  // The whole site rose 50%, the page rose 50%: nothing to credit to the test.
  const seasonal = leadChange({ pageBefore: 20, pageAfter: 30, siteBefore: 220, siteAfter: 330 });
  assert.equal(seasonal.verdict, "no_clear_change");
  assert.equal("expected" in seasonal ? seasonal.expected : null, 30);
  // Flat site, page doubled from 20 to 40: a clear rise of about 20.
  const up = leadChange({ pageBefore: 20, pageAfter: 40, siteBefore: 220, siteAfter: 240 });
  assert.equal(up.verdict, "up");
  assert.equal("change" in up ? up.change : null, 20);
  // Small wobble on a flat site is not called.
  assert.equal(
    leadChange({ pageBefore: 10, pageAfter: 13, siteBefore: 210, siteAfter: 213 }).verdict,
    "no_clear_change",
  );
  const down = leadChange({ pageBefore: 40, pageAfter: 15, siteBefore: 240, siteAfter: 215 });
  assert.equal(down.verdict, "down");
});
