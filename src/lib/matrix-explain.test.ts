import { test } from "node:test";
import assert from "node:assert/strict";
import { gapExplained, classifyGap, positionBand } from "./matrix";

const domains = ["litefinance.org", "fluxcharts.com", "trendspider.com"];

test("Dominated names the competitor that dominates", () => {
  const row = { you: 12, competitors: [16, 1, null] };
  const gap = classifyGap(row.you, row.competitors);
  assert.equal(gap, "Dominated");
  const e = gapExplained({ ...row, gap }, domains)!;
  assert.equal(e.badge, "Dominated by fluxcharts.com");
  assert.match(e.detail, /^fluxcharts\.com dominates at position 1; you are at 12\./);
});

test("Untapped with your page ranking says to strengthen it", () => {
  const row = { you: 12, competitors: [null, null, null] };
  const e = gapExplained({ ...row, gap: classifyGap(row.you, row.competitors) }, domains)!;
  assert.equal(e.badge, "Untapped");
  assert.match(e.detail, /Your page is at 12/);
});

test("Defend says you lead", () => {
  const row = { you: 2, competitors: [8, null, null] };
  const e = gapExplained({ ...row, gap: classifyGap(row.you, row.competitors) }, domains)!;
  assert.equal(e.badge, "You lead: defend");
});

test("contest cases the framework leaves open are explained plainly", () => {
  const names = ["rival.com", "other.com"];
  const above = gapExplained({ gap: "Contest", you: 3, competitors: [1, null] }, names);
  assert.equal(above?.badge, "Contest with A");
  assert.match(above?.detail ?? "", /top 3 at 3, but rival\.com is above you at 1/);
  const close = gapExplained({ gap: "Contest", you: 5, competitors: [null, 2] }, names);
  assert.match(close?.detail ?? "", /other\.com is at 2 and you are close behind at 5/);
  const open = gapExplained({ gap: "Contest", you: 7, competitors: [6, null] }, names);
  assert.match(open?.detail ?? "", /Nobody you track holds the top 3/);
});

test("positions are banded for colour", () => {
  assert.equal(positionBand(2), "top3");
  assert.equal(positionBand(4), "page1");
  assert.equal(positionBand(11), "beyond");
  assert.equal(positionBand(null), "beyond");
});
