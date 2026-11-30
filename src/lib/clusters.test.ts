import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  analyseCluster,
  brandjackingShare,
  guessType,
  linkKey,
  type PageScan,
  type PostType,
} from "./clusters";

const scan = (
  url: string,
  title: string,
  links: string[],
  extra: Partial<PageScan> = {},
): PageScan => ({
  url,
  finalUrl: url,
  ok: true,
  title,
  links: links.map(linkKey),
  emailForm: false,
  ...extra,
});
const D = "https://a.com/seo-services/";
const post = (
  id: number,
  type: PostType,
  title: string,
  links: string[],
  extra: Partial<PageScan> = {},
) => {
  const url = `https://a.com/p${id}/`;
  return { id, url, type, title, scan: scan(url, title, links, extra) };
};

describe("cluster audit", () => {
  it("guesses post types from the playbook title formulas", () => {
    assert.equal(guessType("How much does it cost to hire an SEO consultant?"), "Cost");
    assert.equal(guessType("Exness vs IC Markets: what's the actual difference?"), "Comparison");
    assert.equal(guessType("Should I learn forex or stocks?"), "Comparison");
    assert.equal(guessType("Should I hire an agency?"), "Question");
    assert.equal(guessType("Best free forex trading courses"), "Cost");
    assert.equal(guessType("Prop Firm Trading Guide"), "Question");
    assert.equal(guessType("Forex Trading: Why It's Not for Everyone"), "Question");
    assert.equal(guessType("Lot size calculator"), "Template");
    assert.equal(guessType("12 trading journal examples that work"), "Examples");
    assert.equal(guessType("Best prop firms for South African traders in 2026"), "Listicle");
    assert.equal(linkKey("https://www.A.com/x/?q=1#y"), "a.com/x");
  });

  it("passes a complete, well linked cluster", () => {
    const all = (i: number) =>
      [1, 2, 3, 4, 5, 6]
        .filter((n) => n !== i)
        .map((n) => `https://a.com/p${n}`)
        .concat(D);
    const r = analyseCluster({
      destination: scan(D, "SEO services", ["https://a.com/contact"]),
      posts: [
        post(1, "Cost", "How much does it cost to hire an SEO agency?", all(1)),
        post(2, "Comparison", "SEO vs ads", all(2)),
        post(3, "Question", "Should I do SEO myself?", all(3)),
        post(4, "Examples", "SEO report examples", all(4)),
        post(5, "Template", "SEO audit template", all(5)),
        post(6, "Listicle", "Best SEO tools", all(6)),
      ],
    });
    assert.equal(r.passed, r.total, JSON.stringify(r.checks.filter((c) => c.status !== "pass")));
    assert.deepEqual(r.nextToPublish, []);
  });

  it("flags missing types, missing links, links back, gating and titles", () => {
    const r = analyseCluster({
      destination: scan(D, "SEO services", ["https://www.a.com/p3"]),
      posts: [
        post(3, "Question", "Doing SEO yourself", [D, "https://a.com/p4"]),
        post(4, "Template", "SEO template", ["https://a.com/p3"], { emailForm: true }),
        post(7, "Brandjacking", "What Atomic Habits gets wrong", []),
        post(8, "Brandjacking", "Book review", []),
      ],
    });
    const by = Object.fromEntries(r.checks.map((c) => [c.id, c]));
    assert.equal(by["six-types"]?.status, "fail");
    assert.deepEqual(r.nextToPublish, ["Cost", "Comparison", "Examples", "Listicle"]);
    assert.equal(by["order"]?.status, "warn");
    assert.deepEqual(by["to-destination"]?.items, [
      "SEO template",
      "What Atomic Habits gets wrong",
      "Book review",
    ]);
    assert.equal(by["no-link-back"]?.status, "warn");
    assert.equal(by["brandjacking"]?.status, "warn");
    assert.equal(by["ungated"]?.status, "warn");
    assert.equal(by["question-title"]?.status, "warn");
    assert.equal(r.matrix.find((m) => m.postId === 3)?.fromPosts, 1);
  });

  it("keeps brandjacking to 20% of output", () => {
    assert.deepEqual(
      brandjackingShare(["Cost", "Brandjacking", "Question", "Examples", "Template"]),
      { share: 0.2, overLimit: false },
    );
    assert.equal(brandjackingShare(["Cost", "Brandjacking", "Brandjacking"]).overLimit, true);
  });
});
