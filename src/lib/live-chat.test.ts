import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { showLiveChat } from "./live-chat";

describe("live chat pages", () => {
  it("shows on public pages", () => {
    for (const path of [
      "/",
      "/about",
      "/contact",
      "/blog",
      "/blog/some-post",
      "/services/ux-ui-design",
      "/tools/free-on-page-seo-audit-tool",
      "/seo-intelligence",
      "/privacy-policy",
      "/apps-and-more",
      "/administration",
      "/reviews",
    ]) {
      assert.equal(showLiveChat(path), true, path);
    }
  });

  it("stays off embeds, signed in pages and private links", () => {
    for (const path of [
      "/embed/seo-audit",
      "/admin",
      "/admin/",
      "/app",
      "/app/",
      "/app/billing/return",
      "/r/abc123",
      "/audit/abc123",
      "/draft",
      "/draft/",
    ]) {
      assert.equal(showLiveChat(path), false, path);
    }
  });
});
