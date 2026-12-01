import { test } from "node:test";
import assert from "node:assert/strict";
import { analyse, cpcFor, ESTIMATE_KEY, typicalCpc, type GapSettings } from "./visibility-gap";

const settings = (cpc: number): GapSettings =>
  ({ brandTerms: [], cpc, months: 1, minImpressions: 0 }) as unknown as GapSettings;

test("typical cost per click is the volume weighted median", () => {
  assert.equal(
    typicalCpc([
      { cpc: 0.4, volume: 1000 },
      { cpc: 0.6, volume: 800 },
      { cpc: 12, volume: 50 },
      { cpc: null, volume: 5000 },
      { cpc: 0, volume: 900 },
    ]),
    0.4,
  );
  assert.equal(
    typicalCpc([
      { cpc: 0.4, volume: 100 },
      { cpc: 0.6, volume: 800 },
      { cpc: 12, volume: 50 },
    ]),
    0.6,
  );
  assert.equal(
    typicalCpc([
      { cpc: 1, volume: 10 },
      { cpc: 2, volume: 10 },
    ]),
    null,
  );
});

test("own price, then typed average, then the estimate", () => {
  const cpcs = { "lot size": 2, [ESTIMATE_KEY]: 0.8 };
  assert.equal(cpcFor("Lot size", settings(0), cpcs), 2);
  assert.equal(cpcFor("other", settings(1.5), cpcs), 1.5);
  assert.equal(cpcFor("other", settings(0), cpcs), 0.8);
  assert.equal(cpcFor("other", settings(0), { "lot size": 2 }), 0);
});

test("the estimate gives an ad value when Google Ads has no prices", () => {
  const rows = [
    { query: "0.1 lot size in dollars", clicks: 6, impressions: 2096, ctr: 0.003, position: 2.8 },
  ];
  const without = analyse(rows as never, settings(0), {});
  assert.equal(without.hasCpc, false);
  const withEstimate = analyse(rows as never, settings(0), { [ESTIMATE_KEY]: 0.5 });
  assert.equal(withEstimate.hasCpc, true);
  assert.ok(withEstimate.adValuePerMonth > 0);
  assert.equal(withEstimate.cpcFromAds, 0);
});
