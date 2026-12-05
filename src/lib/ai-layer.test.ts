// Unit tests for the AI layer's checks: what the AI reads of a page, and how
// its answers are rebuilt from the real data so counts and quotes are never invented.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  briefMarkdownFromWriteup,
  cleanBriefWriteup,
  cleanWatchRead,
  cleanWhyCited,
  groupsFromIds,
  noDash,
  pageDigest,
} from "./ai-layer";

describe("page digest", () => {
  it("reads the title, H1, headings and opening text, skipping menus and scripts", () => {
    const html = `<html><head><title>Lot size calculator | GT</title><script>var x = 1;</script></head>
      <body><nav><h2>Menu heading</h2></nav><main><h1>Lot size calculator</h1>
      <p>Work out the right lot size for any forex trade in seconds with this calculator.</p>
      <h2>How lot size works</h2><h3>Pip value</h3><p>Short.</p></main><footer><p>Footer text that should not appear here at all.</p></footer></body></html>`;
    const d = pageDigest(html, "https://gt.example/lot");
    assert.equal(d.title, "Lot size calculator | GT");
    assert.equal(d.h1, "Lot size calculator");
    assert.deepEqual(d.headings, ["How lot size works", "Pip value"]);
    assert.match(d.opening, /^Work out the right lot size/);
    assert.doesNotMatch(d.opening, /Footer/);
  });
});

describe("AI answers rebuilt from the data", () => {
  it("keeps a Watch read only when both pages and the advice are there, without dashes", () => {
    const urls: [string, string] = ["https://a.example/x", "https://a.example/y"];
    const ok = cleanWatchRead(
      {
        pages: [
          { url: urls[0], intent: "Explains what a pip is — for beginners." },
          { url: urls[1], intent: "A calculator for pip value." },
        ],
        same: "different",
        why: "One teaches, one calculates.",
        action: "Link them to each other.",
      },
      urls,
    );
    assert.equal(ok?.same, "different");
    assert.equal(ok?.pages[0]?.intent, "Explains what a pip is, for beginners.");
    assert.equal(cleanWatchRead({ pages: [], why: "x", action: "y" }, urls), null);
    assert.equal(
      cleanWatchRead(
        { pages: [{ intent: "a" }, { intent: "b" }], same: "maybe", why: "w", action: "a" },
        urls,
      )?.same,
      "unclear",
    );
  });

  it("groups only real ids, each once, drops small groups and sorts by size", () => {
    const items = [1, 2, 3, 4, 5, 6].map((id) => ({ id, title: `q${id}` }));
    const groups = groupsFromIds(
      {
        groups: [
          { title: "Small", ids: [1, 2], angle: "a" },
          { title: "Big", ids: [3, 4, 5, 99], angle: "b" },
          { title: "Repeat", ids: [1, 6], angle: "c" },
          { title: "", ids: [6, 5], angle: "d" },
        ],
      },
      items,
    );
    assert.deepEqual(
      groups.map((g) => [g.title, g.items.map((i) => i.id)]),
      [
        ["Big", [3, 4, 5]],
        ["Small", [1, 2]],
      ],
    );
    assert.deepEqual(groupsFromIds("not json", items), []);
  });

  it("checks brief write-ups and why cited answers", () => {
    const w = cleanBriefWriteup({
      h1: "Lot size calculator for forex",
      intro: "Find your lot size fast.",
      angle: "Worked examples in rand.",
      outline: [
        { heading: "What lot size means", level: 2, covers: "Define it." },
        { heading: "Standard, mini and micro lots", level: 3, covers: "Sizes." },
        { heading: "How to use the lot size calculator", level: 2, covers: "Steps." },
      ],
      faqs: ["What lot size should a beginner use?"],
    });
    assert.ok(w);
    assert.match(
      briefMarkdownFromWriteup("lot size calculator", w),
      /### Standard, mini and micro lots/,
    );
    assert.equal(cleanBriefWriteup({ h1: "x", outline: [{ heading: "a" }] }), null);
    assert.deepEqual(
      cleanWhyCited({ reasons: ["They define it first."], changes: ["Add a definition."] }),
      {
        reasons: ["They define it first."],
        changes: ["Add a definition."],
      },
    );
    assert.equal(cleanWhyCited({ reasons: [], changes: ["x"] }), null);
    assert.equal(noDash("Fast - and simple — always"), "Fast, and simple, always");
  });
});
