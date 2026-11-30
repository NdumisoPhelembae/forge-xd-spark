import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { confidence, controlGroup, verdict, type QueryRow } from "./ctr-verdict";

const row = (query: string, clicks: number, impressions: number, position: number): QueryRow => ({
  query,
  clicks,
  impressions,
  position,
});

/** Ten similar keywords around position 3 whose click rate falls 20% between the windows. */
const siteBefore = Array.from({ length: 10 }, (_, i) => row(`kw ${i}`, 100, 1000, 3));
const siteAfter = Array.from({ length: 10 }, (_, i) => row(`kw ${i}`, 80, 1000, 3));

describe("comparison group", () => {
  it("measures the site wide change among similar, untouched keywords", () => {
    const c = controlGroup(
      [...siteBefore, row("tested", 10, 1000, 3), row("far away", 5, 1000, 9)],
      [...siteAfter, row("tested", 50, 1000, 3), row("far away", 50, 1000, 9)],
      3.2,
      ["Tested"],
    );
    assert.equal(c?.keywords, 10);
    assert.ok(Math.abs(c!.ctrRatio - 0.8) < 1e-9);
    assert.ok(Math.abs(c!.impressionsRatio - 1) < 1e-9);
  });

  it("needs enough keywords to count", () => {
    assert.equal(controlGroup(siteBefore.slice(0, 3), siteAfter.slice(0, 3), 3, []), null);
  });
});

describe("confidence", () => {
  it("says too little data on a few hundred impressions", () => {
    assert.equal(
      confidence(
        { clicks: 6, impressions: 300, position: 3 },
        { clicks: 9, impressions: 300, position: 3 },
      ),
      "too_little",
    );
  });
  it("says clear when a real change sits on thousands of impressions", () => {
    assert.equal(
      confidence(
        { clicks: 300, impressions: 30000, position: 3 },
        { clicks: 600, impressions: 30000, position: 3 },
      ),
      "clear",
    );
  });
  it("says no clear change when there was plenty of data and nothing moved", () => {
    assert.equal(
      confidence(
        { clicks: 3000, impressions: 30000, position: 3 },
        { clicks: 3010, impressions: 30000, position: 3 },
      ),
      "no_change",
    );
  });
});

describe("verdict", () => {
  it("keeps a rewrite that held steady while the whole site dropped", () => {
    // The keyword stays at 10% while similar keywords fall 20%: below the 11% benchmark,
    // so the old rule said rewrite, but against the site it is 25% better.
    const control = controlGroup(siteBefore, siteAfter, 3, []);
    const v = verdict({
      before: { clicks: 1000, impressions: 10000, position: 3 },
      after: { clicks: 1000, impressions: 10000, position: 3 },
      benchmark: 0.11,
      control,
    });
    assert.equal(v.status, "on_track");
    assert.ok(Math.abs(v.lift! - 0.25) < 1e-9);
    assert.equal(v.confidence, "clear");
  });

  it("does not credit a weak rewrite carried by a site wide lift", () => {
    const control = controlGroup(siteAfter, siteBefore, 3, []); // the site rose 25%
    const v = verdict({
      before: { clicks: 800, impressions: 10000, position: 3 },
      after: { clicks: 900, impressions: 10000, position: 3 }, // +12.5%, less than the site
      benchmark: 0.11,
      control,
    });
    assert.equal(v.status, "rewrite");
    assert.ok(v.lift! < 0);
  });

  it("says visibility up when impressions soar and the click rate holds", () => {
    const v = verdict({
      before: { clicks: 50, impressions: 2000, position: 3 },
      after: { clicks: 75, impressions: 3000, position: 2.8 },
      benchmark: 0.11,
      control: null,
    });
    assert.equal(v.status, "visibility_up");
    assert.ok(Math.abs(v.impressionsChange - 0.5) < 1e-9);
  });

  it("still asks for a rewrite when nothing improved", () => {
    const v = verdict({
      before: { clicks: 50, impressions: 2000, position: 3 },
      after: { clicks: 48, impressions: 2000, position: 3 },
      benchmark: 0.11,
      control: null,
    });
    assert.equal(v.status, "rewrite");
  });

  it("keeps the SOP-003 rule: meeting the benchmark is on track", () => {
    const v = verdict({
      before: { clicks: 50, impressions: 2000, position: 3 },
      after: { clicks: 240, impressions: 2000, position: 3 },
      benchmark: 0.11,
      control: null,
    });
    assert.equal(v.status, "on_track");
  });
});
