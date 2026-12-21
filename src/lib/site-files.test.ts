// The sitemap, llms.txt and robots.txt for forgexd.studio (8 December 2026):
// pages come from the route files so new ones are listed without editing a list.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pathForRouteFile, publicPaths } from "./site-pages";
import { readMeta, robotsTxt } from "./llms";

describe("site files", () => {
  it("turns route files into addresses and skips private ones", () => {
    assert.equal(pathForRouteFile("index"), "/");
    assert.equal(pathForRouteFile("blog.index"), "/blog");
    assert.equal(pathForRouteFile("services.ux-ui-design"), "/services/ux-ui-design");
    assert.equal(
      pathForRouteFile("tools.free-on-page-seo-audit-tool"),
      "/tools/free-on-page-seo-audit-tool",
    );
    for (const name of [
      "app",
      "admin",
      "draft",
      "embed.seo-audit",
      "__root",
      "blog.$slug",
      "r.$token",
    ])
      assert.equal(pathForRouteFile(name), null, name);
    assert.equal(publicPaths()[0], "/");
    assert.ok(publicPaths().includes("/seo-intelligence"));
  });

  it("reads a page's own title and description for llms.txt", () => {
    const html =
      '<head><title>UX &amp; UI Design | ForgeXD</title><meta content="Research, wireframes &#x27;and&#x27; prototypes." name="description"></head>';
    assert.deepEqual(readMeta(html), {
      title: "UX & UI Design",
      description: "Research, wireframes 'and' prototypes.",
    });
    assert.deepEqual(readMeta("<p>no head</p>"), { title: null, description: null });
  });

  it("names the sitemap on the live domain and keeps private areas out", () => {
    const robots = robotsTxt();
    assert.match(robots, /Sitemap: https:\/\/forgexd\.studio\/sitemap\.xml/);
    assert.match(robots, /Disallow: \/admin/);
    assert.match(robots, /Disallow: \/draft/);
    assert.match(robots, /User-agent: \*\nAllow: \//);
  });
});
