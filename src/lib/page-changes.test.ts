import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { diffSnapshots, inboundChanges, snapshotPage } from "./page-changes";

const page = (title: string, h1: string, words: number, links: string[]) =>
  `<html><head><title>${title}</title><meta name="description" content="About lot sizes"></head>
  <body><nav><a href="/nav-only">Nav</a></nav><h1>${h1}</h1><p>${"word ".repeat(words)}</p>
  ${links.map((l) => `<a href="${l}">x</a>`).join("")}<a href="https://other.com/x">out</a></body></html>`;

describe("page snapshots", () => {
  it("reads what the watcher compares", () => {
    const s = snapshotPage(
      page("Lot size guide", "Lot sizes", 300, ["/a", "/b"]),
      "https://ex.com/guide",
      200,
    );
    assert.equal(s.title, "Lot size guide");
    assert.equal(s.h1, "Lot sizes");
    assert.equal(s.meta, "About lot sizes");
    // Navigation is left out of content length; links out count the whole page, same site only.
    assert.ok(s.words >= 300 && s.words < 310);
    assert.equal(s.linksOut, 3);
  });

  it("reports meaningful changes and ignores small ones", () => {
    const before = snapshotPage(
      page("Old title", "Lot sizes", 600, ["/a", "/b", "/c", "/d"]),
      "https://ex.com/g",
      200,
    );
    const after = snapshotPage(
      page("New title", "Lot sizes", 610, ["/a"]),
      "https://ex.com/g",
      200,
    );
    const changes = diffSnapshots(before, after);
    assert.deepEqual(
      changes.map((c) => c.field),
      ["title", "links_out"],
    );
    assert.deepEqual(changes[0], { field: "title", old: "Old title", new: "New title" });
  });

  it("reports a page that now redirects without comparing its content", () => {
    const before = snapshotPage(page("T", "H", 500, []), "https://ex.com/g", 200);
    const after = snapshotPage("", "https://ex.com/g", 301, "https://ex.com/new");
    assert.deepEqual(
      diffSnapshots(before, after).map((c) => c.field),
      ["status", "redirect"],
    );
  });
});

describe("internal links pointing in", () => {
  it("flags big changes and orphans, not new pages", () => {
    // Pages 1..6 all link to the guide (index 0) before; after, only page 1 does, and /lonely loses its one link.
    const before = [
      { u: "/guide", l: [] },
      ...Array.from({ length: 6 }, (_, i) => ({ u: `/p${i}`, l: i === 0 ? [0, 7] : [0] })),
      { u: "/lonely", l: [] },
    ];
    const after = [
      { u: "/guide", l: [] },
      ...Array.from({ length: 6 }, (_, i) => ({ u: `/p${i}`, l: i === 0 ? [0] : [] })),
      { u: "/lonely", l: [] },
      { u: "/brand-new", l: [0] },
    ];
    const changes = inboundChanges(before, after);
    assert.deepEqual(changes, [
      { url: "/guide", old: 6, new: 2 },
      { url: "/lonely", old: 1, new: 0 },
    ]);
  });
});
