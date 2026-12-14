import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  embedAccess,
  inspectHostHtml,
  resetEmbedGuard,
  seedEmbedEntryForTests,
  useHourlyChecksForTests,
} from "./embed-guard.server";

const TOOL = "https://forgexd.co.za/tools/free-on-page-seo-audit-tool";
const page = (credit: string, head = "") =>
  `<html><head>${head}</head><body><div data-forgexd-seo-audit data-theme="light">${credit}</div></body></html>`;

describe("inspectHostHtml", () => {
  it("passes the snippet as given", () => {
    assert.equal(
      inspectHostHtml(page(`<p>Powered by <a href="${TOOL}">ForgeXD</a></p>`)).status,
      "ok",
    );
  });

  it("blocks when the credit link is removed", () => {
    assert.equal(inspectHostHtml(page("")).status, "missing");
  });

  it("blocks nofollow, sponsored and ugc links", () => {
    for (const rel of ["nofollow", "sponsored", "ugc noopener"]) {
      assert.equal(
        inspectHostHtml(page(`<a href="${TOOL}" rel="${rel}">ForgeXD</a>`)).status,
        "missing",
        rel,
      );
    }
  });

  it("blocks a hidden link and a nofollow page", () => {
    assert.equal(
      inspectHostHtml(page(`<a href="${TOOL}" style="display:none">ForgeXD</a>`)).status,
      "missing",
    );
    assert.equal(
      inspectHostHtml(
        page(`<a href="${TOOL}">ForgeXD</a>`, `<meta name="robots" content="index, nofollow">`),
      ).status,
      "missing",
    );
  });

  it("accepts a followed link to the new forgexd.studio domain", () => {
    assert.equal(
      inspectHostHtml(
        page(`<a href="https://forgexd.studio/tools/free-on-page-seo-audit-tool">ForgeXD</a>`),
      ).status,
      "ok",
    );
  });

  it("accepts any followed forgexd.co.za link, including www", () => {
    assert.equal(
      inspectHostHtml(page(`<a href="https://www.forgexd.co.za/">ForgeXD</a>`)).status,
      "ok",
    );
  });

  it("never blocks a page whose HTML does not hold the embed code", () => {
    assert.equal(
      inspectHostHtml("<html><body><div id=app></div></body></html>").status,
      "unverifiable",
    );
  });
});

describe("embedAccess", () => {
  beforeEach(() => resetEmbedGuard());

  it("refuses a direct visit with no host page", async () => {
    assert.deepEqual(await embedAccess(undefined, undefined), {
      allowed: false,
      reason: "not-embedded",
    });
  });

  it("refuses a page address from another site than the referrer", async () => {
    assert.deepEqual(await embedAccess("https://cheater.example/", "https://ghosttraders.co/x/"), {
      allowed: false,
      reason: "page-mismatch",
    });
  });

  it("does not treat a request from inside the widget as forgexd.co.za", async () => {
    const result = await embedAccess(
      "https://forgexd.co.za/embed/seo-audit?theme=light",
      undefined,
    );
    assert.equal(result.allowed, false);
  });

  it("never judges one site by pages recorded under another site's address", async () => {
    // Pages on attacker.example whose paths contain //victim.example/ must not count
    // as victim.example pages.
    for (let i = 0; i < 25; i += 1)
      seedEmbedEntryForTests(`https://attacker.example/p${i}//victim.example/x`, "missing");
    // The victim has enough checked pages to be judged as a whole, all with the credit.
    for (let i = 0; i < 20; i += 1) seedEmbedEntryForTests(`https://victim.example/p${i}`, "ok");
    assert.deepEqual(
      await embedAccess("https://victim.example/", "https://victim.example/brand-new-page"),
      { allowed: true },
    );
  });

  it("rechecks a blocked page even when new page checks have used the hourly budget", async () => {
    // The page is blocked, then its owner restores the credit link. Someone else
    // floods the widget with new page addresses to use up the shared budget.
    seedEmbedEntryForTests("https://restored.invalid/page", "missing");
    const later = Date.now() + 25 * 60 * 60 * 1000;
    useHourlyChecksForTests(later);
    // The recheck still runs. The page cannot be read here, so it is let through
    // rather than left blocked on the old result.
    assert.deepEqual(
      await embedAccess("https://restored.invalid/", "https://restored.invalid/page", later),
      { allowed: true },
    );
  });

  it("allows forgexd.co.za itself", async () => {
    assert.deepEqual(await embedAccess("https://forgexd.co.za/", undefined), { allowed: true });
  });
});
