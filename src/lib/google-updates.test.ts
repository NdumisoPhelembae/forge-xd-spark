import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeImpact,
  daysToFinal,
  impactSentence,
  kindOf,
  parseFeed,
  updateWindows,
  verdictOf,
} from "./google-updates";

test("the feed keeps ranking updates only, newest first", () => {
  const list = parseFeed([
    {
      id: "a1",
      external_desc: "September 2026 spam update",
      begin: "2026-09-24T16:15:00+00:00",
      end: "2026-10-08T08:00:00+00:00",
      service_name: "Ranking",
    },
    {
      id: "b2",
      external_desc: "November 2026 core update",
      begin: "2026-11-24T15:02:00+00:00",
      service_name: "Ranking",
    },
    {
      id: "c3",
      external_desc: "Indexing issue affecting some sites",
      begin: "2026-10-01T00:00:00+00:00",
      service_name: "Indexing",
    },
  ]);
  assert.deepEqual(
    list.map((u) => [u.id, u.kind, u.begin, u.end]),
    [
      ["b2", "core", "2026-11-24", null],
      ["a1", "spam", "2026-09-24", "2026-10-08"],
    ],
  );
  assert.deepEqual(parseFeed("nope"), []);
  assert.equal(kindOf("March 2024 helpful content update"), "helpful");
});

test("an update Google has only announced is left out, and starts on its release day", () => {
  // The feed as it stood on 25 December 2026.
  const january = {
    id: "jan",
    external_desc: "January 2027 core update",
    begin: "2026-12-16T18:00:00+00:00",
    service_name: "Ranking",
    updates: [
      { when: "2026-12-16T22:51:05+00:00", text: "Preannounced the January 2027 core update." },
    ],
  };
  const december = {
    id: "dec",
    external_desc: "December 2026 core update",
    begin: "2026-11-24T15:02:00+00:00",
    end: "2026-12-18T10:10:00+00:00",
    service_name: "Ranking",
    updates: [
      {
        when: "2026-12-18T10:09:53+00:00",
        text: "The rollout was complete as of December 18, 2026.",
      },
      {
        when: "2026-12-16T16:35:47+00:00",
        text: "Released the December 2026 core update on December 2, 2026. This core update applies to all.",
      },
      { when: "2026-11-24T15:03:11+00:00", text: "Preannounced the December 2026 core update." },
    ],
  };
  const november = {
    id: "nov",
    external_desc: "November 2026 core update",
    begin: "2026-11-10T18:06:00+00:00",
    end: "2026-11-24T10:00:00+00:00",
    service_name: "Ranking",
    updates: [
      { when: "2026-11-10T18:07:00+00:00", text: "Released the November 2026 core update." },
    ],
  };
  const starts = (feed: unknown) => parseFeed(feed).map((u) => [u.id, u.begin]);
  assert.deepEqual(starts([january, december, november]), [
    ["dec", "2026-12-02"],
    ["nov", "2026-11-10"],
  ]);
  // Even with other wording, an update named after a later month has not started.
  assert.deepEqual(starts([{ ...january, updates: [{ text: "Scheduled for January." }] }]), []);
  // Once released, it counts from the day Google gives, or the day of the note.
  const released = (text: string) => ({
    ...january,
    updates: [{ when: "2027-01-12T17:00:00+00:00", text }, ...january.updates],
  });
  assert.deepEqual(
    starts([released("Released the January 2027 core update on January 9, 2027.")]),
    [["jan", "2027-01-09"]],
  );
  assert.deepEqual(starts([released("Released the January 2027 core update.")]), [
    ["jan", "2027-01-12"],
  ]);
});

test("windows: 56 days each side once settled, equal early reads before that", () => {
  // Like Google's dashboard: Sep 24 start, Jul 31 to Sep 24 against Sep 25 to Nov 19.
  const full = updateWindows("2026-09-24", "2026-12-01");
  assert.deepEqual(full, {
    before: { start: "2026-07-31", end: "2026-09-24" },
    after: { start: "2026-09-25", end: "2026-11-19" },
    days: 56,
    final: true,
  });
  const early = updateWindows("2026-11-10", "2026-11-30");
  assert.deepEqual(early, {
    before: { start: "2026-10-22", end: "2026-11-10" },
    after: { start: "2026-11-11", end: "2026-11-30" },
    days: 20,
    final: false,
  });
  assert.equal(updateWindows("2026-11-24", "2026-11-29"), null, "under a week");
  assert.equal(daysToFinal("2026-11-10", "2026-11-30"), 36);
});

const row = (key: string, clicks: number, impressions = clicks * 20, position = 5) => ({
  key,
  clicks,
  impressions,
  position,
});

test("impact: totals, brand split, movers and pages that came and went", () => {
  const windows = updateWindows("2026-09-24", "2026-12-01")!;
  const impact = computeImpact({
    windows,
    before: { clicks: 4300, impressions: 19000, ctr: 0.226, position: 9.1 },
    after: { clicks: 5100, impressions: 16600, ctr: 0.307, position: 8.2 },
    pagesBefore: [
      row("https://a.co/lot-size", 100),
      row("https://a.co/old", 50),
      row("https://a.co/tiny", 2),
    ],
    pagesAfter: [
      row("https://a.co/lot-size", 300),
      row("https://a.co/old", 20),
      row("https://a.co/new", 15),
    ],
    queriesBefore: [row("ghosttraders", 500), row("lot size", 100), row("pip value", 40)],
    queriesAfter: [row("ghosttraders", 510), row("lot size", 260), row("pip value", 10)],
    brandTerms: ["ghosttraders"],
    ai: { before: 30, after: 45, byAssistant: [{ name: "ChatGPT", before: 20, after: 35 }] },
  });
  assert.equal(verdictOf(impact), "gained");
  assert.deepEqual(impact.brand, { before: 500, after: 510 });
  assert.deepEqual(impact.nonBrand, { before: 140, after: 270 });
  assert.deepEqual(
    impact.pagesUp.map((m) => [m.key, m.clicksBefore, m.clicksAfter]),
    [
      ["https://a.co/lot-size", 100, 300],
      ["https://a.co/new", 0, 15],
    ],
  );
  assert.equal(impact.pagesUp[1]?.positionBefore, null);
  assert.deepEqual(
    impact.pagesDown.map((m) => m.key),
    ["https://a.co/old"],
  );
  assert.deepEqual(
    impact.searchesUp.map((m) => m.key),
    ["lot size"],
    "brand searches are left out",
  );
  assert.deepEqual(
    impact.searchesDown.map((m) => m.key),
    ["pip value"],
  );
  assert.equal(impact.newPages, 1);
  assert.equal(impact.lostPages, 1);
  assert.equal(
    impactSentence(impact),
    "Clicks +19%, impressions -13%, click through rate 22.6% to 30.7%, average position 9.1 to 8.2. Non brand clicks +93%, brand clicks +2%.",
  );
  assert.equal(
    verdictOf({ before: impact.before, after: { ...impact.after, clicks: 4250 } }),
    "held",
  );
});
