import { test } from "node:test";
import assert from "node:assert/strict";
import { bandFor, TOO_SHORT_BAND } from "./seo-audit";
import { shownBand } from "./live-bands";

test("URL audits get live page wording for every band", () => {
  assert.equal(shownBand(bandFor(90), true), "Strong page, only small tweaks left");
  assert.equal(shownBand(bandFor(84), true), "Good page, a few fixes to make");
  assert.equal(shownBand(bandFor(64), true), "Needs real work to rank well");
  assert.equal(shownBand(bandFor(39), true), "Major issues are holding it back");
  for (let score = 0; score <= 100; score += 1)
    assert.doesNotMatch(shownBand(bandFor(score), true), /publish/i);
});

test("drafts and the too short band keep the engine's words", () => {
  assert.equal(shownBand(bandFor(90), false), "Great, ready to publish");
  assert.equal(shownBand(TOO_SHORT_BAND, true), TOO_SHORT_BAND);
});
